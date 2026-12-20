import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  MAX_PROMPT_FILE_CHARS,
  MAX_PROMPT_FILES_CHARS,
  MAX_PROMPT_REVISIONS,
  entityIdSchema,
  isoTimestampSchema,
  promptFileNameSchema,
  promptIdSchema,
  promptVersionSchema,
} from "../../shared/index.js";

const PROMPT_SETTINGS_FILE = "prompt-settings.json";

const promptFileContentSchema = z
  .string()
  .max(MAX_PROMPT_FILE_CHARS, `提示词内容不能超过 ${MAX_PROMPT_FILE_CHARS} 字符`)
  .refine((value) => value.trim().length > 0, "提示词内容不能为空");

const storedRevisionSchema = z
  .object({
    id: entityIdSchema,
    savedAt: isoTimestampSchema,
    files: z.record(promptFileNameSchema, promptFileContentSchema),
  })
  .strict();

const storedPromptSchema = z
  .object({
    id: promptIdSchema,
    version: promptVersionSchema,
    currentRevisionId: entityIdSchema.nullable(),
    revisions: z.array(storedRevisionSchema).max(MAX_PROMPT_REVISIONS),
  })
  .strict()
  .superRefine((prompt, ctx) => {
    const revisionIds = new Set<string>();
    prompt.revisions.forEach((revision, index) => {
      if (revisionIds.has(revision.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["revisions", index, "id"],
          message: "提示词历史版本 ID 不能重复",
        });
      }
      revisionIds.add(revision.id);

      const total = Object.values(revision.files).reduce(
        (sum, content) => sum + content.length,
        0,
      );
      if (total > MAX_PROMPT_FILES_CHARS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["revisions", index, "files"],
          message: `提示词内容合计不能超过 ${MAX_PROMPT_FILES_CHARS} 字符`,
        });
      }
    });

    if (
      prompt.currentRevisionId !== null &&
      !revisionIds.has(prompt.currentRevisionId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currentRevisionId"],
        message: "当前提示词版本不存在",
      });
    }
  });

export const persistedPromptSettingsSchema = z
  .object({
    schemaVersion: z.literal(1),
    prompts: z.array(storedPromptSchema),
  })
  .strict()
  .superRefine((settings, ctx) => {
    const keys = new Set<string>();
    settings.prompts.forEach((prompt, index) => {
      const key = `${prompt.id}@${prompt.version}`;
      if (keys.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["prompts", index],
          message: `重复的提示词设置 ${key}`,
        });
      }
      keys.add(key);
    });
  });

export type StoredPromptSettings = z.infer<typeof persistedPromptSettingsSchema>;

export type PromptSettingsReadResult =
  | { readonly kind: "missing" }
  | { readonly kind: "valid"; readonly settings: StoredPromptSettings }
  | { readonly kind: "invalid" };

export interface PromptSettingsStore {
  read(): Promise<PromptSettingsReadResult>;
  write(settings: StoredPromptSettings): Promise<void>;
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

export class FilePromptSettingsStore implements PromptSettingsStore {
  private readonly directory: string;
  private readonly filePath: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.directory = path.resolve(dataDir);
    this.filePath = path.join(this.directory, PROMPT_SETTINGS_FILE);
  }

  async read(): Promise<PromptSettingsReadResult> {
    let raw: string;
    try {
      raw = await readFile(this.filePath, "utf8");
    } catch (error) {
      return isMissing(error) ? { kind: "missing" } : { kind: "invalid" };
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return { kind: "invalid" };
    }

    const parsed = persistedPromptSettingsSchema.safeParse(json);
    if (!parsed.success) return { kind: "invalid" };
    return { kind: "valid", settings: parsed.data };
  }

  async write(settings: StoredPromptSettings): Promise<void> {
    const validated = persistedPromptSettingsSchema.parse(settings);
    await this.enqueue(async () => {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const tempPath = path.join(
        this.directory,
        `.${PROMPT_SETTINGS_FILE}.${randomUUID()}.tmp`,
      );
      try {
        await writeFile(tempPath, `${JSON.stringify(validated, null, 2)}\n`, {
          encoding: "utf8",
          mode: 0o600,
        });
        await rename(tempPath, this.filePath);
        await chmod(this.filePath, 0o600).catch(() => undefined);
      } finally {
        await rm(tempPath, { force: true }).catch(() => undefined);
      }
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

export function createFilePromptSettingsStore(
  dataDir: string,
): PromptSettingsStore {
  return new FilePromptSettingsStore(dataDir);
}
