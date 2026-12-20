import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PROMPT_MANIFEST_FILE,
  buildPromptManifest,
  createPromptRegistry,
  writePromptManifest,
} from "../../src/server/ai/index.js";

let promptsDir: string;

beforeEach(async () => {
  promptsDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-prompts-"));
});

afterEach(async () => {
  await rm(promptsDir, { recursive: true, force: true });
});

async function writePromptFile(
  id: string,
  version: string,
  fileName: string,
  content: string,
): Promise<string> {
  const directory = path.join(promptsDir, id, version);
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, fileName);
  await writeFile(file, content, "utf8");
  return file;
}

describe("prompt manifest and registry", () => {
  it("builds a manifest, writes it, and loads the prompt contents", async () => {
    await writePromptFile("lesson", "1", "base.md", "基础讲解规则");
    await writePromptFile("lesson", "1", "problem.md", "问题单元规则");
    await writePromptFile("outline", "2", "system.md", "大纲规则");

    const manifest = await writePromptManifest(promptsDir);
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.prompts.map((prompt) => `${prompt.id}@${prompt.version}`)).toEqual([
      "lesson@1",
      "outline@2",
    ]);
    expect(manifest.prompts[0]?.files.map((file) => file.path)).toEqual([
      "base.md",
      "problem.md",
    ]);
    expect(manifest.prompts[0]?.files[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);

    const registry = await createPromptRegistry(promptsDir);
    const lesson = registry.get({ id: "lesson", version: "1" });
    expect(lesson.files["base.md"]).toBe("基础讲解规则");
    expect(lesson.files["problem.md"]).toBe("问题单元规则");
    expect(registry.list()).toEqual([
      { id: "lesson", version: "1" },
      { id: "outline", version: "2" },
    ]);
    expect(() => registry.get({ id: "missing", version: "1" })).toThrow(
      /提示词不存在/,
    );
  });

  it("fails when the manifest is missing or malformed", async () => {
    await expect(createPromptRegistry(promptsDir)).rejects.toMatchObject({
      code: "manifest_missing",
    });

    await writeFile(path.join(promptsDir, PROMPT_MANIFEST_FILE), "{broken", "utf8");
    await expect(createPromptRegistry(promptsDir)).rejects.toMatchObject({
      code: "manifest_invalid",
    });
  });

  it("rejects duplicate prompt versions in a manifest", async () => {
    const manifest = {
      schemaVersion: 1,
      prompts: [
        {
          id: "lesson",
          version: "1",
          files: [{ path: "base.md", sha256: "0".repeat(64) }],
        },
        {
          id: "lesson",
          version: "1",
          files: [{ path: "base.md", sha256: "0".repeat(64) }],
        },
      ],
    };
    await writeFile(
      path.join(promptsDir, PROMPT_MANIFEST_FILE),
      JSON.stringify(manifest),
      "utf8",
    );

    await expect(createPromptRegistry(promptsDir)).rejects.toMatchObject({
      code: "manifest_invalid",
    });
  });

  it("rejects path-like prompt IDs in a manifest", async () => {
    const manifest = {
      schemaVersion: 1,
      prompts: [
        {
          id: "../escape",
          version: "1",
          files: [{ path: "base.md", sha256: "0".repeat(64) }],
        },
      ],
    };
    await writeFile(
      path.join(promptsDir, PROMPT_MANIFEST_FILE),
      JSON.stringify(manifest),
      "utf8",
    );

    await expect(createPromptRegistry(promptsDir)).rejects.toMatchObject({
      code: "manifest_invalid",
    });
  });

  it("fails when a prompt file hash no longer matches the manifest", async () => {
    const file = await writePromptFile("lesson", "1", "base.md", "原始内容");
    await writePromptManifest(promptsDir);
    await writeFile(file, "被修改的内容", "utf8");

    await expect(createPromptRegistry(promptsDir)).rejects.toMatchObject({
      code: "hash_mismatch",
    });
  });

  it("fails when a manifest-listed prompt file is missing", async () => {
    const file = await writePromptFile("lesson", "1", "base.md", "原始内容");
    await writePromptManifest(promptsDir);
    await unlink(file);

    await expect(createPromptRegistry(promptsDir)).rejects.toMatchObject({
      code: "file_missing",
    });
  });

  it("rejects empty prompt files while building a manifest", async () => {
    await writePromptFile("lesson", "1", "base.md", "   \n");
    await expect(buildPromptManifest(promptsDir)).rejects.toMatchObject({
      code: "empty_prompt_file",
    });
  });

  it("can load the repository's current prompt manifest", async () => {
    const registry = await createPromptRegistry();
    expect(Array.isArray(registry.list())).toBe(true);
  });
});
