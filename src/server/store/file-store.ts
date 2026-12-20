import { randomUUID } from "node:crypto";
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import type { ZodType } from "zod";
import {
  courseSchema,
  entityIdSchema,
  learningEventSchema,
  type Course,
  type LearningEvent,
} from "../../shared/index.js";
import {
  StoreError,
  type CourseListResult,
  type CourseStore,
  type EventReadResult,
  type StoreWarning,
} from "./contracts.js";

const COURSE_FILE = "course.json";
const EVENTS_FILE = "activities.jsonl";

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function isMissing(error: unknown): boolean {
  return isNodeError(error) && error.code === "ENOENT";
}

export interface FileCourseStoreOptions<TEvent> {
  /**
   * 测试或扩展可注入自己的事件联合；生产默认使用共享的 LearningEvent 联合。
   * 注入的是完整事件 schema，不会跳过结构校验。
   */
  readonly eventSchema?: ZodType<TEvent>;
}

export class FileCourseStore<TEvent = LearningEvent>
  implements CourseStore<TEvent>
{
  private readonly dataDir: string;
  private readonly coursesDir: string;
  private readonly eventSchema: ZodType<TEvent>;
  private readonly tails = new Map<string, Promise<void>>();

  constructor(
    dataDir: string,
    options: FileCourseStoreOptions<TEvent> = {},
  ) {
    this.dataDir = path.resolve(dataDir);
    this.coursesDir = path.join(this.dataDir, "courses");
    this.eventSchema =
      options.eventSchema ??
      (learningEventSchema as unknown as ZodType<TEvent>);
  }

  async listCourses(): Promise<CourseListResult> {
    let entries;
    try {
      entries = await readdir(this.coursesDir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return { courses: [], warnings: [] };
      throw this.ioError("读取课程目录失败", error);
    }

    const courses: Course[] = [];
    const warnings: StoreWarning[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || !entityIdSchema.safeParse(entry.name).success) continue;

      try {
        const course = await this.readCourse(entry.name);
        if (course) {
          courses.push(course);
        } else {
          warnings.push({
            code: "corrupt_course",
            file: this.relativeFile(path.join(this.coursesDir, entry.name, COURSE_FILE)),
            message: "课程目录缺少 course.json",
          });
        }
      } catch (error) {
        if (error instanceof StoreError && error.code === "course_corrupt") {
          warnings.push({
            code: "corrupt_course",
            file: this.relativeFile(path.join(this.coursesDir, entry.name, COURSE_FILE)),
            message: error.message,
          });
        } else {
          throw error;
        }
      }
    }

    courses.sort(
      (a, b) =>
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id),
    );
    return { courses, warnings };
  }

  async readCourse(id: string): Promise<Course | null> {
    const directory = this.courseDirectory(id);
    return this.withLock(id, () => this.readCourseUnlocked(directory, id));
  }

  async createCourse(course: Course): Promise<void> {
    const validated = this.validateCourse(course);
    const id = validated.id;
    const directory = this.courseDirectory(id);

    await this.withLock(id, async () => {
      await this.ensureCoursesDir();
      try {
        await mkdir(directory);
      } catch (error) {
        if (isNodeError(error) && error.code === "EEXIST") {
          throw new StoreError("course_exists", `课程 ${id} 已存在`);
        }
        throw this.ioError("创建课程目录失败", error);
      }

      try {
        await this.writeCourseFile(directory, validated);
      } catch (error) {
        await rm(directory, { recursive: true, force: true }).catch(() => undefined);
        if (error instanceof StoreError) throw error;
        throw this.ioError("写入课程文件失败", error);
      }
    });
  }

  async saveCourse(course: Course): Promise<void> {
    const validated = this.validateCourse(course);
    const id = validated.id;
    const directory = this.courseDirectory(id);

    await this.withLock(id, async () => {
      const existing = await this.readCourseUnlocked(directory, id);
      if (!existing) {
        throw new StoreError("course_not_found", `课程 ${id} 不存在`);
      }

      try {
        await this.writeCourseFile(directory, validated);
      } catch (error) {
        if (error instanceof StoreError) throw error;
        throw this.ioError("写入课程文件失败", error);
      }
    });
  }

  async readEvents(id: string): Promise<EventReadResult<TEvent>> {
    const directory = this.courseDirectory(id);
    return this.withLock(id, () => this.readEventsUnlocked(directory));
  }

  async appendEvent(id: string, event: TEvent): Promise<void> {
    const directory = this.courseDirectory(id);
    const parsedEvent = this.eventSchema.safeParse(event);
    if (!parsedEvent.success) {
      throw new StoreError("invalid_event", "事件不符合共享契约", { cause: parsedEvent.error });
    }

    await this.withLock(id, async () => {
      const existing = await this.readCourseUnlocked(directory, id);
      if (!existing) {
        throw new StoreError("course_not_found", `课程 ${id} 不存在`);
      }

      try {
        await appendFile(
          path.join(directory, EVENTS_FILE),
          `${JSON.stringify(parsedEvent.data)}\n`,
          "utf8",
        );
      } catch (error) {
        throw this.ioError("追加事件失败", error);
      }
    });
  }

  async deleteCourse(id: string): Promise<boolean> {
    const directory = this.courseDirectory(id);
    return this.withLock(id, async () => {
      try {
        const info = await stat(directory);
        if (!info.isDirectory()) return false;
      } catch (error) {
        if (isMissing(error)) return false;
        throw this.ioError("读取课程目录失败", error);
      }

      try {
        await rm(directory, { recursive: true, force: true });
        return true;
      } catch (error) {
        throw this.ioError("删除课程失败", error);
      }
    });
  }

  private async readCourseUnlocked(directory: string, id: string): Promise<Course | null> {
    const file = path.join(directory, COURSE_FILE);
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if (isMissing(error)) return null;
      throw this.ioError("读取课程文件失败", error);
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      throw new StoreError("course_corrupt", "course.json 不是合法 JSON", { cause: error });
    }

    const parsed = courseSchema.safeParse(json);
    if (!parsed.success) {
      throw new StoreError("course_corrupt", "course.json 结构无效", { cause: parsed.error });
    }
    if (parsed.data.id !== id) {
      throw new StoreError("course_corrupt", "course.json 的 ID 与目录不一致");
    }
    return parsed.data;
  }

  private async readEventsUnlocked(
    directory: string,
  ): Promise<EventReadResult<TEvent>> {
    const file = path.join(directory, EVENTS_FILE);
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if (isMissing(error)) return { events: [], warnings: [] };
      throw this.ioError("读取事件文件失败", error);
    }

    const events: TEvent[] = [];
    const warnings: StoreWarning[] = [];
    const lines = raw.split(/\r?\n/);

    lines.forEach((line, index) => {
      if (line.trim() === "") return;

      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        warnings.push({
          code: "corrupt_event",
          file: this.relativeFile(file),
          line: index + 1,
          message: "事件不是合法 JSON",
        });
        return;
      }

      const parsed = this.eventSchema.safeParse(json);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        warnings.push({
          code: "corrupt_event",
          file: this.relativeFile(file),
          line: index + 1,
          message: issue
            ? `事件结构无效：${issue.path.join(".") || "root"} ${issue.message}`
            : "事件结构无效",
        });
        return;
      }
      events.push(parsed.data);
    });

    return { events, warnings };
  }

  private validateCourse(course: Course): Course {
    const parsed = courseSchema.safeParse(course);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "course"}: ${issue.message}`)
        .join("; ");
      throw new StoreError("invalid_course", `课程数据无效：${details}`, { cause: parsed.error });
    }
    return parsed.data;
  }

  private async writeCourseFile(directory: string, course: Course): Promise<void> {
    await this.writeAtomically(
      path.join(directory, COURSE_FILE),
      `${JSON.stringify(course, null, 2)}\n`,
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

  private async ensureCoursesDir(): Promise<void> {
    try {
      await mkdir(this.coursesDir, { recursive: true });
    } catch (error) {
      throw this.ioError("创建课程数据目录失败", error);
    }
  }

  private courseDirectory(id: string): string {
    if (!entityIdSchema.safeParse(id).success) {
      throw new StoreError("invalid_id", "课程 ID 不合法");
    }

    const directory = path.resolve(this.coursesDir, id);
    if (path.relative(this.coursesDir, directory) !== id) {
      throw new StoreError("invalid_id", "课程 ID 不合法");
    }
    return directory;
  }

  private relativeFile(file: string): string {
    return path.relative(this.dataDir, file).split(path.sep).join("/");
  }

  private ioError(message: string, error: unknown): StoreError {
    return new StoreError("io_error", message, { cause: error });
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
