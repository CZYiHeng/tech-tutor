import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  modelApiKeySchema,
  modelBaseUrlSchema,
  modelIdSchema,
} from "../../shared/index.js";

const MODEL_SETTINGS_FILE = "model-settings.json";

const persistedModelSettingsSchema = z
  .object({
    schemaVersion: z.literal(1),
    baseUrl: modelBaseUrlSchema,
    model: modelIdSchema,
    apiKey: modelApiKeySchema.nullable(),
  })
  .strict();

export type StoredModelSettings = z.infer<typeof persistedModelSettingsSchema>;

export type ModelSettingsReadResult =
  | { readonly kind: "missing" }
  | { readonly kind: "valid"; readonly settings: StoredModelSettings }
  | { readonly kind: "invalid" };

export interface ModelSettingsStore {
  read(): Promise<ModelSettingsReadResult>;
  write(settings: StoredModelSettings): Promise<void>;
  delete(): Promise<void>;
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

export class FileModelSettingsStore implements ModelSettingsStore {
  private readonly directory: string;
  private readonly filePath: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.directory = path.resolve(dataDir);
    this.filePath = path.join(this.directory, MODEL_SETTINGS_FILE);
  }

  async read(): Promise<ModelSettingsReadResult> {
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

    const parsed = persistedModelSettingsSchema.safeParse(json);
    if (!parsed.success) return { kind: "invalid" };
    return { kind: "valid", settings: parsed.data };
  }

  async write(settings: StoredModelSettings): Promise<void> {
    const validated = persistedModelSettingsSchema.parse(settings);
    await this.enqueue(async () => {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const tempPath = path.join(
        this.directory,
        `.${MODEL_SETTINGS_FILE}.${randomUUID()}.tmp`,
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

  async delete(): Promise<void> {
    await this.enqueue(async () => {
      await rm(this.filePath, { force: true });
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

export function createFileModelSettingsStore(
  dataDir: string,
): ModelSettingsStore {
  return new FileModelSettingsStore(dataDir);
}
