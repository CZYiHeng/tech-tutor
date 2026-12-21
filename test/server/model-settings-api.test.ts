import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import {
  ModelError,
  createUnavailableRubricReviewer,
  createUnavailableTutorAI,
} from "../../src/server/ai/index.js";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import type { CourseService } from "../../src/server/services/course-service.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import { createModelSettingsService } from "../../src/server/services/model-settings-service.js";
import {
  createFileModelSettingsStore,
  type ModelSettingsStore,
} from "../../src/server/settings/index.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const API_KEY = "super-secret-key";
const tempDirs: string[] = [];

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

interface TestApp {
  readonly app: ReturnType<typeof createApp>;
  readonly store: ModelSettingsStore;
}

async function makeTestApp(options: {
  readonly env?: Record<string, string | undefined>;
  readonly generate?: () => Promise<string>;
} = {}): Promise<TestApp> {
  const dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-settings-api-"));
  tempDirs.push(dataDir);
  const store = createFileModelSettingsStore(dataDir);
  const runner = new FakeModelRunner(
    options.generate
      ? { generate: async () => options.generate?.() ?? "OK" }
      : { generate: async () => "OK" },
  );
  const modelSettings = await createModelSettingsService({
    envModel: loadConfig(options.env ?? {}).model,
    store,
    runtimeFactory: (config) => ({
      modelId: config.model,
      runner: config.configured ? runner : null,
      tutorAI: createUnavailableTutorAI(),
      rubricReviewer: createUnavailableRubricReviewer(),
    }),
  });
  const app = createApp({
    modelSettings,
    courseService: unusedCourseService,
    learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
  });
  return { app, store };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("model settings API", () => {
  it("reports an empty configuration and never stores the key in responses", async () => {
    const { app, store } = await makeTestApp();

    const initial = await request(app)
      .get("/api/model-settings")
      .set("Origin", "https://example.invalid");
    expect(initial.status).toBe(200);
    expect(initial.body).toEqual({
      configured: false,
      baseUrl: null,
      model: null,
      hasApiKey: false,
      source: "none",
      hasSavedConfig: false,
      warning: null,
    });
    expect(initial.headers["cache-control"]).toBe("no-store");
    expect(initial.headers["access-control-allow-origin"]).toBeUndefined();

    const saved = await request(app).put("/api/model-settings").send({
      baseUrl: "https://api.example.com/v1/",
      model: "demo-model",
      apiKey: API_KEY,
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      configured: true,
      baseUrl: "https://api.example.com/v1",
      model: "demo-model",
      hasApiKey: true,
      source: "ui",
      hasSavedConfig: true,
    });
    expect(saved.text).not.toContain(API_KEY);
    expect((await store.read()).kind).toBe("valid");

    const health = await request(app).get("/api/health");
    expect(health.body).toEqual({
      status: "ok",
      configured: true,
      model: "demo-model",
    });

    const read = await request(app).get("/api/model-settings");
    expect(read.text).not.toContain(API_KEY);
    const deleted = await request(app).delete("/api/model-settings");
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({
      configured: false,
      source: "none",
      hasSavedConfig: false,
    });
    expect(deleted.text).not.toContain(API_KEY);
  });

  it("rejects invalid addresses and protects a saved key when the address changes", async () => {
    const { app, store } = await makeTestApp();

    const invalid = await request(app).put("/api/model-settings").send({
      baseUrl: "https://user:password@api.example.com/v1",
      model: "demo-model",
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("bad_request");

    await request(app).put("/api/model-settings").send({
      baseUrl: "https://api.example.com/v1",
      model: "first",
      apiKey: API_KEY,
    });
    const keep = await request(app).put("/api/model-settings").send({
      baseUrl: "https://api.example.com/v1",
      model: "second",
    });
    expect(keep.status).toBe(200);
    expect(keep.body.hasApiKey).toBe(true);

    const changed = await request(app).put("/api/model-settings").send({
      baseUrl: "https://other.example.com/v1",
      model: "third",
    });
    expect(changed.status).toBe(400);
    expect(changed.body.error.code).toBe("model_api_key_required");
    expect(changed.text).not.toContain(API_KEY);
    expect((await store.read()).kind).toBe("valid");

    const cleared = await request(app).put("/api/model-settings").send({
      baseUrl: "https://other.example.com/v1",
      model: "third",
      apiKey: null,
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({
      baseUrl: "https://other.example.com/v1",
      model: "third",
      hasApiKey: false,
    });
  });

  it("removes the UI configuration and falls back to .env", async () => {
    const { app } = await makeTestApp({
      env: {
        TUTOR_BASE_URL: "https://env.example.com/v1",
        TUTOR_MODEL: "env-model",
        TUTOR_API_KEY: "env-key",
      },
    });

    const before = await request(app).get("/api/model-settings");
    expect(before.body).toMatchObject({
      configured: true,
      baseUrl: "https://env.example.com/v1",
      model: "env-model",
      hasApiKey: true,
      source: "env",
      hasSavedConfig: false,
    });

    await request(app).put("/api/model-settings").send({
      baseUrl: "https://ui.example.com/v1",
      model: "ui-model",
      apiKey: "ui-key",
    });
    const removed = await request(app).delete("/api/model-settings");
    expect(removed.body).toMatchObject({
      configured: true,
      model: "env-model",
      baseUrl: "https://env.example.com/v1",
      hasApiKey: true,
      source: "env",
      hasSavedConfig: false,
    });
  });

  it("tests only the saved configuration and requires a JSON request", async () => {
    const { app } = await makeTestApp();
    const unconfigured = await request(app)
      .post("/api/model-settings/test")
      .send({});
    expect(unconfigured.status).toBe(503);
    expect(unconfigured.body.error.code).toBe("model_not_configured");

    await request(app).put("/api/model-settings").send({
      baseUrl: "https://api.example.com/v1",
      model: "demo-model",
      apiKey: API_KEY,
    });
    const notJson = await request(app)
      .post("/api/model-settings/test")
      .set("Content-Type", "text/plain")
      .send("{}");
    expect(notJson.status).toBe(400);

    const success = await request(app)
      .post("/api/model-settings/test")
      .send({});
    expect(success.status).toBe(200);
    expect(success.body).toEqual({ ok: true });
    expect(success.text).not.toContain(API_KEY);
    expect(success.headers["cache-control"]).toBe("no-store");
  });

  it("maps model test failures without exposing the key", async () => {
    const { app } = await makeTestApp({
      generate: async () => {
        throw new ModelError("auth", "模型鉴权失败。");
      },
    });
    await request(app).put("/api/model-settings").send({
      baseUrl: "https://api.example.com/v1",
      model: "demo-model",
      apiKey: API_KEY,
    });

    const response = await request(app)
      .post("/api/model-settings/test")
      .send({});
    expect(response.status).toBe(502);
    expect(response.body.error).toMatchObject({ code: "model_auth" });
    expect(response.text).not.toContain(API_KEY);
  });
});
