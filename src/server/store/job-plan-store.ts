import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  entityIdSchema,
  jobPlanSchema,
  type JobPlan,
} from "../../shared/index.js";

const JOB_PLAN_FILE = "plan.json";

export type JobPlanWarningCode = "corrupt_job_plan";

export interface JobPlanWarning {
  readonly code: JobPlanWarningCode;
  readonly file: string;
  readonly message: string;
}

export interface JobPlanListResult {
  readonly plans: JobPlan[];
  readonly warnings: JobPlanWarning[];
}

export type JobPlanStoreErrorCode =
  | "invalid_id"
  | "invalid_job_plan"
  | "job_plan_exists"
  | "job_plan_not_found"
  | "job_plan_corrupt"
  | "job_plan_io_error";

export class JobPlanStoreError extends Error {
  readonly code: JobPlanStoreErrorCode;

  constructor(code: JobPlanStoreErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "JobPlanStoreError";
    this.code = code;
  }
}

export interface JobPlanStore {
  list(): Promise<JobPlanListResult>;
  read(id: string): Promise<JobPlan | null>;
  create(plan: JobPlan): Promise<void>;
  save(plan: JobPlan): Promise<void>;
  delete(id: string): Promise<boolean>;
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function isMissing(error: unknown): boolean {
  return isNodeError(error) && error.code === "ENOENT";
}

export class FileJobPlanStore implements JobPlanStore {
  private readonly dataDir: string;
  private readonly jobPlansDir: string;
  private readonly tails = new Map<string, Promise<void>>();

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.jobPlansDir = path.join(this.dataDir, "job-plans");
  }

  async list(): Promise<JobPlanListResult> {
    let entries;
    try {
      entries = await readdir(this.jobPlansDir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return { plans: [], warnings: [] };
      throw this.ioError("读取岗位计划目录失败", error);
    }

    const plans: JobPlan[] = [];
    const warnings: JobPlanWarning[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || !entityIdSchema.safeParse(entry.name).success) {
        continue;
      }
      try {
        const plan = await this.readUnlocked(entry.name);
        if (plan) {
          plans.push(plan);
        } else {
          warnings.push({
            code: "corrupt_job_plan",
            file: this.relativeFile(path.join(this.jobPlansDir, entry.name, JOB_PLAN_FILE)),
            message: "岗位计划目录缺少 plan.json",
          });
        }
      } catch (error) {
        if (
          error instanceof JobPlanStoreError &&
          error.code === "job_plan_corrupt"
        ) {
          warnings.push({
            code: "corrupt_job_plan",
            file: this.relativeFile(path.join(this.jobPlansDir, entry.name, JOB_PLAN_FILE)),
            message: error.message,
          });
        } else {
          throw error;
        }
      }
    }

    plans.sort(
      (a, b) =>
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt) ||
        a.id.localeCompare(b.id),
    );
    return { plans, warnings };
  }

  async read(id: string): Promise<JobPlan | null> {
    this.planDirectory(id);
    return this.withLock(id, () => this.readUnlocked(id));
  }

  async create(plan: JobPlan): Promise<void> {
    const validated = this.validate(plan);
    const id = validated.id;
    const directory = this.planDirectory(id);

    await this.withLock(id, async () => {
      await this.ensureJobPlansDir();
      try {
        await mkdir(directory);
      } catch (error) {
        if (isNodeError(error) && error.code === "EEXIST") {
          throw new JobPlanStoreError("job_plan_exists", `岗位计划 ${id} 已存在`);
        }
        throw this.ioError("创建岗位计划目录失败", error);
      }

      try {
        await this.writePlanFile(directory, validated);
      } catch (error) {
        await rm(directory, { recursive: true, force: true }).catch(() => undefined);
        if (error instanceof JobPlanStoreError) throw error;
        throw this.ioError("写入岗位计划文件失败", error);
      }
    });
  }

  async save(plan: JobPlan): Promise<void> {
    const validated = this.validate(plan);
    const id = validated.id;
    const directory = this.planDirectory(id);

    await this.withLock(id, async () => {
      const existing = await this.readUnlocked(id);
      if (!existing) {
        throw new JobPlanStoreError("job_plan_not_found", `岗位计划 ${id} 不存在`);
      }

      try {
        await this.writePlanFile(directory, validated);
      } catch (error) {
        if (error instanceof JobPlanStoreError) throw error;
        throw this.ioError("写入岗位计划文件失败", error);
      }
    });
  }

  async delete(id: string): Promise<boolean> {
    const directory = this.planDirectory(id);
    return this.withLock(id, async () => {
      try {
        const info = await stat(directory);
        if (!info.isDirectory()) return false;
      } catch (error) {
        if (isMissing(error)) return false;
        throw this.ioError("读取岗位计划目录失败", error);
      }

      try {
        await rm(directory, { recursive: true, force: true });
        return true;
      } catch (error) {
        throw this.ioError("删除岗位计划失败", error);
      }
    });
  }

  private async readUnlocked(id: string): Promise<JobPlan | null> {
    const directory = this.planDirectory(id);
    const file = path.join(directory, JOB_PLAN_FILE);
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if (isMissing(error)) return null;
      throw this.ioError("读取岗位计划文件失败", error);
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      throw new JobPlanStoreError(
        "job_plan_corrupt",
        "plan.json 不是合法 JSON",
        { cause: error },
      );
    }

    const parsed = jobPlanSchema.safeParse(json);
    if (!parsed.success) {
      throw new JobPlanStoreError("job_plan_corrupt", "plan.json 结构无效", {
        cause: parsed.error,
      });
    }
    if (parsed.data.id !== id) {
      throw new JobPlanStoreError(
        "job_plan_corrupt",
        "plan.json 的 ID 与目录不一致",
      );
    }
    return parsed.data;
  }

  private validate(plan: JobPlan): JobPlan {
    const parsed = jobPlanSchema.safeParse(plan);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "jobPlan"}: ${issue.message}`)
        .join("; ");
      throw new JobPlanStoreError(
        "invalid_job_plan",
        `岗位计划数据无效：${details}`,
        { cause: parsed.error },
      );
    }
    return parsed.data;
  }

  private async writePlanFile(directory: string, plan: JobPlan): Promise<void> {
    await this.writeAtomically(
      path.join(directory, JOB_PLAN_FILE),
      `${JSON.stringify(plan, null, 2)}\n`,
    );
  }

  private async writeAtomically(file: string, content: string): Promise<void> {
    const temporaryFile = path.join(
      path.dirname(file),
      `.${path.basename(file)}.${randomUUID()}.tmp`,
    );
    try {
      await writeFile(temporaryFile, content, { encoding: "utf8", flag: "wx" });
      await rename(temporaryFile, file);
    } catch (error) {
      await rm(temporaryFile, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  private async ensureJobPlansDir(): Promise<void> {
    try {
      await mkdir(this.jobPlansDir, { recursive: true });
    } catch (error) {
      throw this.ioError("创建岗位计划数据目录失败", error);
    }
  }

  private planDirectory(id: string): string {
    if (!entityIdSchema.safeParse(id).success) {
      throw new JobPlanStoreError("invalid_id", "岗位计划 ID 不合法");
    }

    const directory = path.resolve(this.jobPlansDir, id);
    if (path.relative(this.jobPlansDir, directory) !== id) {
      throw new JobPlanStoreError("invalid_id", "岗位计划 ID 不合法");
    }
    return directory;
  }

  private relativeFile(file: string): string {
    return path.relative(this.dataDir, file).split(path.sep).join("/");
  }

  private ioError(message: string, error: unknown): JobPlanStoreError {
    return new JobPlanStoreError("job_plan_io_error", message, { cause: error });
  }

  private withLock<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(id) ?? Promise.resolve();
    const run = previous.then(task);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(id, tail);
    void tail.finally(() => {
      if (this.tails.get(id) === tail) this.tails.delete(id);
    });
    return run;
  }
}
