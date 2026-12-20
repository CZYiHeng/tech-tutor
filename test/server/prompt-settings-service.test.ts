import { beforeAll, describe, expect, it } from "vitest";
import {
  ACTIVE_PROMPT_CATALOG,
  createPromptRegistry,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import {
  createPromptSettingsService,
  type PromptSettingsService,
} from "../../src/server/services/prompt-settings-service.js";
import type {
  PromptSettingsReadResult,
  PromptSettingsStore,
  StoredPromptSettings,
} from "../../src/server/settings/index.js";

class MemoryPromptSettingsStore implements PromptSettingsStore {
  settings: StoredPromptSettings | null = null;
  readResult: PromptSettingsReadResult | null = null;
  writeError: Error | null = null;
  writeCalls = 0;

  async read(): Promise<PromptSettingsReadResult> {
    if (this.readResult !== null) return this.readResult;
    return this.settings
      ? { kind: "valid", settings: structuredClone(this.settings) }
      : { kind: "missing" };
  }

  async write(settings: StoredPromptSettings): Promise<void> {
    this.writeCalls += 1;
    if (this.writeError !== null) throw this.writeError;
    this.settings = structuredClone(settings);
  }
}

let baseRegistry: PromptRegistry;

beforeAll(async () => {
  baseRegistry = await createPromptRegistry();
});

async function createService(
  store: PromptSettingsStore,
): Promise<PromptSettingsService> {
  return createPromptSettingsService({
    baseRegistry,
    store,
    now: () => new Date("2026-12-19T00:00:00.000Z"),
  });
}

function baseContent(id = "example", version = "1", file = "system.md"): string {
  return baseRegistry.get({ id, version }).files[file] ?? "";
}

describe("PromptSettingsService", () => {
  it("lists the active prompt catalog in its default state", async () => {
    const service = await createService(new MemoryPromptSettingsStore());
    const result = service.list();

    expect(result.warning).toBeNull();
    expect(result.prompts.map((prompt) => `${prompt.id}@${prompt.version}`)).toEqual(
      ACTIVE_PROMPT_CATALOG.map(
        (entry) => `${entry.ref.id}@${entry.ref.version}`,
      ),
    );
    const outline = result.prompts.find((prompt) => prompt.id === "outline");
    expect(outline).toMatchObject({
      version: "1",
      isCustom: false,
      effectiveVersion: "1",
      revisionCount: 0,
      updatedAt: null,
    });
    expect(outline?.files.map((file) => file.name)).toEqual([
      "repair.md",
      "system.md",
    ]);
    expect(outline?.files.every((file) => !file.isOverridden)).toBe(true);

    const builtin = service.promptRegistry.get({ id: "example", version: "1" });
    expect(builtin.source).toBe("builtin");
    expect(builtin.effectiveVersion).toBe("1");
  });

  it("saves a custom revision and exposes it through the effective registry", async () => {
    const store = new MemoryPromptSettingsStore();
    const service = await createService(store);
    const customContent = "## 新规则\n\n自定义示例提示词";

    const result = await service.update("example", "1", {
      files: { "system.md": customContent },
    });
    const prompt = result.prompt;

    expect(result.warning).toBeNull();
    expect(prompt.isCustom).toBe(true);
    expect(prompt.effectiveVersion).toMatch(/^1-custom-[a-f0-9]{12}$/);
    expect(prompt.revisionCount).toBe(1);
    expect(prompt.updatedAt).toBe("2026-12-19T00:00:00.000Z");
    expect(prompt.files).toEqual([
      { name: "system.md", content: customContent, isOverridden: true },
    ]);
    expect(prompt.revisions[0]).toMatchObject({
      isCurrent: true,
      effectiveVersion: prompt.effectiveVersion,
    });

    expect(baseContent()).toContain("示例导师");
    const effective = service.promptRegistry.get({ id: "example", version: "1" });
    expect(effective.source).toBe("custom");
    expect(effective.effectiveVersion).toBe(prompt.effectiveVersion);
    expect(effective.files["system.md"]).toBe(customContent);
    expect(store.settings?.prompts).toHaveLength(1);
  });

  it("does not create another revision for identical content", async () => {
    const service = await createService(new MemoryPromptSettingsStore());
    const first = await service.update("example", "1", {
      files: { "system.md": "同一个自定义版本" },
    });
    const second = await service.update("example", "1", {
      files: { "system.md": "同一个自定义版本" },
    });

    expect(second.prompt.revisionCount).toBe(1);
    expect(second.prompt.revisions[0]?.id).toBe(
      first.prompt.revisions[0]?.id,
    );
  });

  it("treats default content as reset, keeps history, and supports rollback", async () => {
    const service = await createService(new MemoryPromptSettingsStore());
    const custom = await service.update("example", "1", {
      files: { "system.md": "自定义版本 A" },
    });
    const revisionId = custom.prompt.revisions[0]?.id;
    if (revisionId === undefined) throw new Error("revision id missing");

    const resetBySave = await service.update("example", "1", {
      files: { "system.md": baseContent() },
    });
    expect(resetBySave.prompt.isCustom).toBe(false);
    expect(resetBySave.prompt.revisionCount).toBe(1);
    expect(resetBySave.prompt.files[0]?.content).toBe(baseContent());

    const rolledBack = await service.rollback("example", "1", { revisionId });
    expect(rolledBack.prompt.isCustom).toBe(true);
    expect(rolledBack.prompt.files[0]?.content).toBe("自定义版本 A");
    expect(rolledBack.prompt.revisions[0]?.isCurrent).toBe(true);

    const reset = await service.reset("example", "1");
    expect(reset.prompt.isCustom).toBe(false);
    expect(reset.prompt.revisionCount).toBe(1);
    expect(reset.prompt.files[0]?.content).toBe(baseContent());
  });

  it("caps each prompt's history at twenty revisions", async () => {
    const service = await createService(new MemoryPromptSettingsStore());

    for (let index = 1; index <= 21; index += 1) {
      await service.update("example", "1", {
        files: { "system.md": `版本 ${index}` },
      });
    }

    const prompt = service.get("example", "1").prompt;
    expect(prompt.revisionCount).toBe(20);
    expect(prompt.files[0]?.content).toBe("版本 21");
    expect(prompt.revisions[0]?.isCurrent).toBe(true);
    expect(
      prompt.revisions.some(
        (revision) => revision.files[0]?.content === "版本 1",
      ),
    ).toBe(false);
    expect(prompt.revisions.at(-1)?.files[0]?.content).toBe("版本 2");
  });

  it("validates the file set, prompt catalog, and rollback target", async () => {
    const service = await createService(new MemoryPromptSettingsStore());

    await expect(
      service.update("outline", "1", {
        files: { "system.md": "只提交一个文件" },
      }),
    ).rejects.toMatchObject({ code: "prompt_file_set_mismatch" });

    await expect(
      service.update("check.review", "1", {
        files: { "system.md": "旧版本不可编辑" },
      }),
    ).rejects.toMatchObject({ code: "prompt_not_found" });

    await expect(
      service.rollback("example", "1", {
        revisionId: "revision-missing-0001",
      }),
    ).rejects.toMatchObject({ code: "prompt_revision_not_found" });
  });

  it("keeps state unchanged when writing the settings file fails", async () => {
    const store = new MemoryPromptSettingsStore();
    const service = await createService(store);
    store.writeError = new Error("disk full");

    await expect(
      service.update("example", "1", {
        files: { "system.md": "不会保存的自定义内容" },
      }),
    ).rejects.toMatchObject({ code: "prompt_settings_write_failed" });

    expect(service.get("example", "1").prompt.isCustom).toBe(false);
    expect(service.promptRegistry.get({ id: "example", version: "1" }).source).toBe(
      "builtin",
    );
  });

  it("falls back to defaults with a warning when the settings file is invalid", async () => {
    const store = new MemoryPromptSettingsStore();
    store.readResult = { kind: "invalid" };
    const service = await createService(store);

    expect(service.list().warning).toMatch(/无法读取/);
    expect(service.get("example", "1").prompt.isCustom).toBe(false);

    store.readResult = null;
    const updated = await service.update("example", "1", {
      files: { "system.md": "修复后的自定义内容" },
    });
    expect(updated.warning).toBeNull();
    expect(updated.prompt.isCustom).toBe(true);
  });

  it("fills files missing from an old revision with current defaults", async () => {
    const store = new MemoryPromptSettingsStore();
    store.settings = {
      schemaVersion: 1,
      prompts: [
        {
          id: "outline",
          version: "1",
          currentRevisionId: "revision-0001",
          revisions: [
            {
              id: "revision-0001",
              savedAt: "2026-12-19T00:00:00.000Z",
              files: { "system.md": "自定义大纲提示" },
            },
          ],
        },
      ],
    };
    const service = await createService(store);
    const files = service.get("outline", "1").prompt.files;

    expect(files.find((file) => file.name === "system.md")?.content).toBe(
      "自定义大纲提示",
    );
    const repair = files.find((file) => file.name === "repair.md");
    expect(repair).toMatchObject({
      content: baseContent("outline", "1", "repair.md"),
      isOverridden: false,
    });
  });

  it("preserves stored entries for non-active prompt versions", async () => {
    const store = new MemoryPromptSettingsStore();
    store.settings = {
      schemaVersion: 1,
      prompts: [
        {
          id: "check.review",
          version: "1",
          currentRevisionId: "revision-0001",
          revisions: [
            {
              id: "revision-0001",
              savedAt: "2026-12-19T00:00:00.000Z",
              files: { "system.md": "旧版本覆盖" },
            },
          ],
        },
      ],
    };
    const service = await createService(store);
    await service.update("example", "1", {
      files: { "system.md": "自定义示例提示" },
    });

    expect(
      store.settings?.prompts.map(
        (prompt) => `${prompt.id}@${prompt.version}`,
      ),
    ).toEqual(["check.review@1", "example@1"]);
  });
});
