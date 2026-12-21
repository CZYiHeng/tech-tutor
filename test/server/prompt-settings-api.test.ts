import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createPromptRegistry,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import type { CourseService } from "../../src/server/services/course-service.js";
import { createPromptSettingsService } from "../../src/server/services/prompt-settings-service.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import {
  createFilePromptSettingsStore,
  type PromptSettingsStore,
} from "../../src/server/settings/index.js";
import {
  promptSettingResponseSchema,
  promptSettingsListResponseSchema,
} from "../../src/shared/index.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const unusedCourseService: CourseService = {
  create: async () => {
    throw new Error("course service should not be called in these tests");
  },
  list: async () => ({ courses: [], warnings: [] }),
  get: async () => null,
  getDetail: async () => null,
  updateState: async () => null,
  exportMarkdown: async () => null,
  updateOutline: async () => null,
  delete: async () => false,
};

const unusedLearningService: LearningService = {
  explain: async () => {
    throw new Error("learning service should not be called in these tests");
  },
  chat: async () => {
    throw new Error("learning service should not be called in these tests");
  },
  focusLesson: async () => {
    throw new Error("learning service should not be called in these tests");
  },
  glossary: async () => {
    throw new Error("learning service should not be called in these tests");
  },
};

let dataDir: string;
let baseRegistry: PromptRegistry;
let store: PromptSettingsStore;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-prompt-api-"));
  baseRegistry = await createPromptRegistry();
  store = createFilePromptSettingsStore(dataDir);
  const promptSettings = await createPromptSettingsService({
    baseRegistry,
    store,
  });
  app = createApp({
    modelSettings: makeTestModelSettings(loadConfig({})),
    courseService: unusedCourseService,
    learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings,
  });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("prompt settings API", () => {
  it("lists the active prompts with no-store caching", async () => {
    const response = await request(app).get("/api/prompts");

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const body = promptSettingsListResponseSchema.parse(response.body);
    expect(body.warning).toBeNull();
    expect(body.prompts).toHaveLength(12);
    expect(body.prompts[0]).toMatchObject({
      id: "outline",
      version: "1",
      isCustom: false,
      effectiveVersion: "1",
      revisionCount: 0,
      updatedAt: null,
    });
    expect(body.prompts[0]?.files.map((file) => file.name)).toEqual([
      "repair.md",
      "system.md",
    ]);
  });

  it("returns one prompt with its effective files and no history by default", async () => {
    const response = await request(app).get("/api/prompts/outline/1");

    expect(response.status).toBe(200);
    const body = promptSettingResponseSchema.parse(response.body);
    expect(body.warning).toBeNull();
    expect(body.prompt.isCustom).toBe(false);
    expect(body.prompt.revisions).toEqual([]);
    expect(body.prompt.files.map((file) => file.name)).toEqual([
      "repair.md",
      "system.md",
    ]);
    expect(body.prompt.files.every((file) => !file.isOverridden)).toBe(true);
    expect(body.prompt.files.every((file) => file.content.length > 0)).toBe(
      true,
    );
  });

  it("saves revisions, rolls back, and resets to the default prompt", async () => {
    const first = await request(app)
      .put("/api/prompts/example/1")
      .send({ files: { "system.md": "第一版自定义提示词" } });
    expect(first.status).toBe(200);
    const firstBody = promptSettingResponseSchema.parse(first.body);
    const firstRevisionId = firstBody.prompt.revisions[0]?.id;
    if (firstRevisionId === undefined) throw new Error("revision id missing");
    expect(firstBody.prompt).toMatchObject({
      isCustom: true,
      revisionCount: 1,
    });
    expect(firstBody.prompt.effectiveVersion).toMatch(
      /^1-custom-[a-f0-9]{12}$/,
    );

    const second = await request(app)
      .put("/api/prompts/example/1")
      .send({ files: { "system.md": "第二版自定义提示词" } });
    expect(second.status).toBe(200);
    const secondBody = promptSettingResponseSchema.parse(second.body);
    expect(secondBody.prompt.revisionCount).toBe(2);
    expect(secondBody.prompt.files[0]?.content).toBe("第二版自定义提示词");

    const rollback = await request(app)
      .post("/api/prompts/example/1/rollback")
      .send({ revisionId: firstRevisionId });
    expect(rollback.status).toBe(200);
    const rollbackBody = promptSettingResponseSchema.parse(rollback.body);
    expect(rollbackBody.prompt.files[0]?.content).toBe("第一版自定义提示词");
    expect(
      rollbackBody.prompt.revisions.find(
        (revision) => revision.id === firstRevisionId,
      )?.isCurrent,
    ).toBe(true);

    const reset = await request(app).delete("/api/prompts/example/1");
    expect(reset.status).toBe(200);
    const resetBody = promptSettingResponseSchema.parse(reset.body);
    expect(resetBody.prompt.isCustom).toBe(false);
    expect(resetBody.prompt.revisionCount).toBe(2);
    expect(resetBody.prompt.files[0]?.content).toBe(
      baseRegistry.get({ id: "example", version: "1" }).files["system.md"],
    );
  });

  it("returns stable errors for invalid prompts, file sets, and revisions", async () => {
    const inactive = await request(app).get("/api/prompts/check.review/1");
    expect(inactive.status).toBe(404);
    expect(inactive.body.error).toMatchObject({ code: "prompt_not_found" });

    const mismatch = await request(app)
      .put("/api/prompts/outline/1")
      .send({ files: { "system.md": "只提交一个文件" } });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error).toMatchObject({
      code: "prompt_file_set_mismatch",
    });

    const emptyContent = await request(app)
      .put("/api/prompts/example/1")
      .send({ files: { "system.md": "   " } });
    expect(emptyContent.status).toBe(400);
    expect(emptyContent.body.error).toMatchObject({ code: "bad_request" });

    const unknownRevision = await request(app)
      .post("/api/prompts/example/1/rollback")
      .send({ revisionId: "revision-missing-0001" });
    expect(unknownRevision.status).toBe(404);
    expect(unknownRevision.body.error).toMatchObject({
      code: "prompt_revision_not_found",
    });

    const invalidId = await request(app).get("/api/prompts/Bad/1");
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error).toMatchObject({ code: "bad_request" });
  });
});
