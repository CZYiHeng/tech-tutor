import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  promptFileNameSchema,
  promptIdSchema,
  promptVersionSchema,
} from "../../shared/index.js";

export { promptIdSchema, promptVersionSchema };

export const PROMPT_MANIFEST_FILE = "manifest.json";
export const DEFAULT_PROMPTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../prompts",
);

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/, "SHA-256 必须是 64 位小写十六进制");

const promptFileSchema = z
  .object({
    path: promptFileNameSchema,
    sha256: sha256Schema,
  })
  .strict();

const promptRecordSchema = z
  .object({
    id: promptIdSchema,
    version: promptVersionSchema,
    files: z.array(promptFileSchema).min(1),
  })
  .strict();

export const promptManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    prompts: z.array(promptRecordSchema),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const promptKeys = new Set<string>();
    manifest.prompts.forEach((prompt, promptIndex) => {
      const key = `${prompt.id}@${prompt.version}`;
      if (promptKeys.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["prompts", promptIndex, "id"],
          message: `重复的提示词引用 ${key}`,
        });
      }
      promptKeys.add(key);

      const fileNames = new Set<string>();
      prompt.files.forEach((file, fileIndex) => {
        if (fileNames.has(file.path)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["prompts", promptIndex, "files", fileIndex, "path"],
            message: `重复的提示词文件 ${file.path}`,
          });
        }
        fileNames.add(file.path);
      });
    });
  });

export type PromptManifest = z.infer<typeof promptManifestSchema>;
export type PromptVersionRef = { readonly id: string; readonly version: string };

export interface LoadedPrompt extends PromptVersionRef {
  readonly files: Readonly<Record<string, string>>;
  readonly source?: "builtin" | "custom";
  readonly effectiveVersion?: string;
}

export function effectivePromptRef(prompt: LoadedPrompt): PromptVersionRef {
  return {
    id: prompt.id,
    version: prompt.effectiveVersion ?? prompt.version,
  };
}

export interface PromptRegistry {
  get(ref: PromptVersionRef): LoadedPrompt;
  list(): readonly PromptVersionRef[];
}

export type PromptErrorCode =
  | "prompts_dir_missing"
  | "manifest_missing"
  | "manifest_invalid"
  | "file_missing"
  | "file_unreadable"
  | "hash_mismatch"
  | "empty_prompt_file"
  | "no_prompt_files"
  | "prompt_not_found";

export class PromptError extends Error {
  readonly code: PromptErrorCode;

  constructor(code: PromptErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PromptError";
    this.code = code;
  }
}

export function requirePromptFile(prompt: LoadedPrompt, fileName: string): string {
  const content = prompt.files[fileName];
  if (content === undefined) {
    throw new PromptError(
      "file_missing",
      `提示词 ${prompt.id}@${prompt.version} 缺少 ${fileName}`,
    );
  }
  return content;
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function promptKey(id: string, version: string): string {
  return `${id}@${version}`;
}

async function sha256Of(buffer: Buffer): Promise<string> {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * 生成 manifest：只扫描 prompts/<id>/<version>/ 目录下的直接 .md 文件。
 * 文件哈希按原始 UTF-8 字节计算，因此修改后不更新 manifest 会被加载器发现。
 */
export async function buildPromptManifest(promptsDir: string): Promise<PromptManifest> {
  let promptEntries;
  try {
    promptEntries = await readdir(promptsDir, { withFileTypes: true });
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new PromptError("prompts_dir_missing", `提示词目录不存在：${promptsDir}`);
    }
    throw error;
  }

  const prompts: PromptManifest["prompts"] = [];

  for (const promptEntry of promptEntries) {
    if (!promptEntry.isDirectory() || !promptIdSchema.safeParse(promptEntry.name).success) {
      continue;
    }

    const promptDir = path.join(promptsDir, promptEntry.name);
    const versionEntries = await readdir(promptDir, { withFileTypes: true });

    for (const versionEntry of versionEntries) {
      if (!versionEntry.isDirectory() || !promptVersionSchema.safeParse(versionEntry.name).success) {
        continue;
      }

      const versionDir = path.join(promptDir, versionEntry.name);
      const files = (await readdir(versionDir, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && promptFileNameSchema.safeParse(entry.name).success)
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b));

      if (files.length === 0) {
        throw new PromptError(
          "no_prompt_files",
          `提示词版本目录没有 .md 文件：${promptEntry.name}@${versionEntry.name}`,
        );
      }

      const manifestFiles: PromptManifest["prompts"][number]["files"] = [];
      for (const fileName of files) {
        const buffer = await readFile(path.join(versionDir, fileName));
        if (buffer.toString("utf8").trim().length === 0) {
          throw new PromptError(
            "empty_prompt_file",
            `提示词文件为空：${promptEntry.name}@${versionEntry.name}/${fileName}`,
          );
        }
        manifestFiles.push({ path: fileName, sha256: await sha256Of(buffer) });
      }

      prompts.push({
        id: promptEntry.name,
        version: versionEntry.name,
        files: manifestFiles,
      });
    }
  }

  prompts.sort(
    (a, b) => a.id.localeCompare(b.id) || a.version.localeCompare(b.version),
  );
  return promptManifestSchema.parse({ schemaVersion: 1, prompts });
}

export async function writePromptManifest(promptsDir: string): Promise<PromptManifest> {
  await mkdir(promptsDir, { recursive: true });
  const manifest = await buildPromptManifest(promptsDir);
  await writeFile(
    path.join(promptsDir, PROMPT_MANIFEST_FILE),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  return manifest;
}

/**
 * 在创建 registry 时校验全部提示词文件的哈希；任何缺失或不一致都直接失败。
 */
export async function createPromptRegistry(
  promptsDir: string = DEFAULT_PROMPTS_DIR,
): Promise<PromptRegistry> {
  const manifestPath = path.join(promptsDir, PROMPT_MANIFEST_FILE);
  let rawManifest: string;
  try {
    rawManifest = await readFile(manifestPath, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new PromptError("manifest_missing", `提示词清单不存在：${manifestPath}`, {
        cause: error,
      });
    }
    throw new PromptError("manifest_invalid", `无法读取提示词清单：${manifestPath}`, {
      cause: error,
    });
  }

  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(rawManifest);
  } catch (error) {
    throw new PromptError("manifest_invalid", `提示词清单不是合法 JSON：${manifestPath}`, {
      cause: error,
    });
  }

  const manifestResult = promptManifestSchema.safeParse(manifestJson);
  if (!manifestResult.success) {
    const details = manifestResult.error.issues
      .map((issue) => `${issue.path.join(".") || "manifest"}: ${issue.message}`)
      .join("; ");
    throw new PromptError("manifest_invalid", `提示词清单结构无效：${details}`, {
      cause: manifestResult.error,
    });
  }

  const loaded = new Map<string, LoadedPrompt>();

  for (const prompt of manifestResult.data.prompts) {
    const files: Record<string, string> = {};
    const versionDir = path.join(promptsDir, prompt.id, prompt.version);

    for (const file of prompt.files) {
      const filePath = path.join(versionDir, file.path);
      let buffer: Buffer;
      try {
        buffer = await readFile(filePath);
      } catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
          throw new PromptError(
            "file_missing",
            `提示词文件不存在：${prompt.id}@${prompt.version}/${file.path}`,
            { cause: error },
          );
        }
        throw new PromptError(
          "file_unreadable",
          `无法读取提示词文件：${prompt.id}@${prompt.version}/${file.path}`,
          { cause: error },
        );
      }

      const hash = await sha256Of(buffer);
      if (hash !== file.sha256) {
        throw new PromptError(
          "hash_mismatch",
          `提示词文件哈希不匹配：${prompt.id}@${prompt.version}/${file.path}；修改提示词后请运行 npm run prompts:manifest`,
        );
      }

      const content = buffer.toString("utf8");
      if (content.trim().length === 0) {
        throw new PromptError(
          "empty_prompt_file",
          `提示词文件为空：${prompt.id}@${prompt.version}/${file.path}`,
        );
      }
      files[file.path] = content;
    }

    loaded.set(promptKey(prompt.id, prompt.version), {
      id: prompt.id,
      version: prompt.version,
      files: Object.freeze(files),
      source: "builtin",
      effectiveVersion: prompt.version,
    });
  }

  return {
    get(ref: PromptVersionRef): LoadedPrompt {
      const prompt = loaded.get(promptKey(ref.id, ref.version));
      if (!prompt) {
        throw new PromptError(
          "prompt_not_found",
          `提示词不存在：${ref.id}@${ref.version}`,
        );
      }
      return prompt;
    },
    list(): readonly PromptVersionRef[] {
      return [...loaded.values()].map((prompt) => ({
        id: prompt.id,
        version: prompt.version,
      }));
    },
  };
}
