import { describe, expect, it } from "vitest";
import {
  MAX_PROMPT_FILE_CHARS,
  MAX_PROMPT_FILES_CHARS,
  promptFileNameSchema,
  promptIdSchema,
  promptRollbackInputSchema,
  promptSettingResponseSchema,
  promptSettingUpdateSchema,
  promptVersionSchema,
} from "../../src/shared/index.js";

describe("prompt settings contracts", () => {
  it("validates prompt ids, versions, and file names", () => {
    expect(promptIdSchema.safeParse("check.review").success).toBe(true);
    expect(promptIdSchema.safeParse("../escape").success).toBe(false);
    expect(promptVersionSchema.safeParse("2").success).toBe(true);
    expect(promptVersionSchema.safeParse("1-custom-abcdef123456").success).toBe(true);
    expect(promptVersionSchema.safeParse("Bad").success).toBe(false);
    expect(promptFileNameSchema.safeParse("system.md").success).toBe(true);
    expect(promptFileNameSchema.safeParse("repair.md").success).toBe(true);
    expect(promptFileNameSchema.safeParse("../system.md").success).toBe(false);
  });

  it("validates update payloads and prompt content limits", () => {
    expect(
      promptSettingUpdateSchema.safeParse({ files: { "system.md": "提示词内容" } })
        .success,
    ).toBe(true);
    expect(
      promptSettingUpdateSchema.safeParse({ files: { "system.md": "   " } }).success,
    ).toBe(false);
    expect(
      promptSettingUpdateSchema.safeParse({
        files: { "system.md": "x".repeat(MAX_PROMPT_FILE_CHARS + 1) },
      }).success,
    ).toBe(false);
    expect(
      promptSettingUpdateSchema.safeParse({
        files: {
          "system.md": "x".repeat(MAX_PROMPT_FILES_CHARS / 2 + 1),
          "repair.md": "y".repeat(MAX_PROMPT_FILES_CHARS / 2 + 1),
        },
      }).success,
    ).toBe(false);
    expect(
      promptSettingUpdateSchema.safeParse({
        files: { "system.md": "ok" },
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      promptSettingUpdateSchema.safeParse({
        files: { "README.txt": "ok" },
      }).success,
    ).toBe(false);
  });

  it("parses prompt detail responses and rollback input", () => {
    const detail = {
      prompt: {
        id: "example",
        version: "1",
        title: "示例学习",
        description: "生成对照示例。",
        isCustom: true,
        effectiveVersion: "1-custom-abcdef123456",
        revisionCount: 1,
        updatedAt: "2026-12-19T00:00:00.000Z",
        files: [
          {
            name: "system.md",
            content: "自定义提示词",
            isOverridden: true,
          },
        ],
        revisions: [
          {
            id: "revision-0001",
            savedAt: "2026-12-19T00:00:00.000Z",
            effectiveVersion: "1-custom-abcdef123456",
            isCurrent: true,
            files: [{ name: "system.md", content: "自定义提示词" }],
          },
        ],
      },
      warning: null,
    };
    expect(promptSettingResponseSchema.safeParse(detail).success).toBe(true);
    expect(
      promptSettingResponseSchema.safeParse({
        ...detail,
        prompt: { ...detail.prompt, revisonCount: 1 },
      }).success,
    ).toBe(false);
    expect(
      promptRollbackInputSchema.safeParse({ revisionId: "revision-0001" }).success,
    ).toBe(true);
    expect(
      promptRollbackInputSchema.safeParse({ revisionId: "short" }).success,
    ).toBe(false);
  });
});
