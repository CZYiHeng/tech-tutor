import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createFilePromptSettingsStore,
  type StoredPromptSettings,
} from "../../src/server/settings/index.js";

let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-prompt-store-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function storedSettings(): StoredPromptSettings {
  return {
    schemaVersion: 1,
    prompts: [
      {
        id: "example",
        version: "1",
        currentRevisionId: "revision-0001",
        revisions: [
          {
            id: "revision-0001",
            savedAt: "2026-12-19T00:00:00.000Z",
            files: { "system.md": "自定义提示词" },
          },
        ],
      },
    ],
  };
}

describe("prompt settings store", () => {
  it("reports a missing file and round-trips valid settings", async () => {
    const store = createFilePromptSettingsStore(dataDir);
    await expect(store.read()).resolves.toEqual({ kind: "missing" });

    const settings = storedSettings();
    await store.write(settings);
    await expect(store.read()).resolves.toEqual({
      kind: "valid",
      settings,
    });
    const file = path.join(dataDir, "prompt-settings.json");
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(settings);
  });

  it("reports invalid JSON and invalid structure", async () => {
    const store = createFilePromptSettingsStore(dataDir);
    const file = path.join(dataDir, "prompt-settings.json");

    await writeFile(file, "{broken", "utf8");
    await expect(store.read()).resolves.toEqual({ kind: "invalid" });

    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 1,
        prompts: [
          {
            id: "example",
            version: "1",
            currentRevisionId: "missing-revision-0001",
            revisions: [
              {
                id: "revision-0001",
                savedAt: "2026-12-19T00:00:00.000Z",
                files: { "system.md": "内容" },
              },
            ],
          },
        ],
      }),
      "utf8",
    );
    await expect(store.read()).resolves.toEqual({ kind: "invalid" });
  });

  it("rejects duplicate prompt entries and more than twenty revisions", async () => {
    const store = createFilePromptSettingsStore(dataDir);
    const duplicated = storedSettings();
    await expect(
      store.write({
        ...duplicated,
        prompts: [...duplicated.prompts, ...duplicated.prompts],
      }),
    ).rejects.toThrow();

    const revisions = Array.from({ length: 21 }, (_, index) => ({
      id: `revision-${String(index).padStart(4, "0")}`,
      savedAt: "2026-12-19T00:00:00.000Z",
      files: { "system.md": `内容 ${index}` },
    }));
    await expect(
      store.write({
        schemaVersion: 1,
        prompts: [
          {
            id: "example",
            version: "1",
            currentRevisionId: revisions[0]?.id ?? null,
            revisions,
          },
        ],
      }),
    ).rejects.toThrow();
  });
});
