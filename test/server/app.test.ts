import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import type { CourseService } from "../../src/server/services/course-service.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const tempDirs: string[] = [];

async function makeWebDist(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "tech-tutor-web-"));
  tempDirs.push(dir);
  await writeFile(path.join(dir, "index.html"), "<html><body>TechTutor test page</body></html>", "utf8");
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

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

describe("createApp", () => {
  it("reports an unconfigured model", async () => {
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
    });
    const response = await request(app)
      .get("/api/health")
      .set("Origin", "https://example.invalid");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body).toEqual({
      status: "ok",
      configured: false,
      model: null,
    });
  });

  it("reports configuration without exposing the API key or base URL", async () => {
    const config = loadConfig({
      TUTOR_BASE_URL: "https://provider.example.com/v1",
      TUTOR_MODEL: "demo-model",
      TUTOR_API_KEY: "super-secret-key",
    });
    const app = createApp({
      modelSettings: makeTestModelSettings(config),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
    });
    const response = await request(app).get("/api/health");

    expect(response.body).toEqual({
      status: "ok",
      configured: true,
      model: "demo-model",
    });
    expect(response.text).not.toContain("super-secret-key");
    expect(response.text).not.toContain("provider.example.com");
  });

  it("returns JSON errors for unknown API routes", async () => {
    const webDist = await makeWebDist();
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
      webDistDir: webDist,
    });
    const response = await request(app).get("/api/does-not-exist");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "not_found", message: "API 路径不存在" },
    });
  });

  it("does not reserve example or verification API endpoints", async () => {
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
    });

    for (const endpoint of [
      "/api/courses/demo/examples",
      "/api/courses/demo/verification",
    ]) {
      const response = await request(app).get(endpoint);
      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        error: { code: "not_found", message: "API 路径不存在" },
      });
    }
  });

  it("serves the built SPA for non-API GET routes", async () => {
    const webDist = await makeWebDist();
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
      webDistDir: webDist,
    });
    const response = await request(app)
      .get("/courses/demo")
      .set("Accept", "text/html");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.text).toContain("TechTutor test page");
  });

  it("serves static assets without falling back to the SPA", async () => {
    const webDist = await makeWebDist();
    await writeFile(path.join(webDist, "app.js"), "console.log('asset');", "utf8");
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
      webDistDir: webDist,
    });
    const response = await request(app).get("/app.js");

    expect(response.status).toBe(200);
    expect(response.text).toContain("console.log('asset');");
  });

  it("sets basic security headers", async () => {
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
    });
    const response = await request(app)
      .get("/api/health")
      .set("Origin", "https://example.invalid");

    expect(response.headers["x-powered-by"]).toBeUndefined();
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["content-security-policy"]).toContain(
      "default-src 'self'",
    );
    expect(response.headers["content-security-policy"]).toContain(
      "form-action 'self'",
    );
    expect(response.headers["content-security-policy"]).toContain(
      "script-src 'self'",
    );
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("rejects request bodies above the 64kb limit", async () => {
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
    });
    const response = await request(app)
      .post("/api/courses")
      .set("Content-Type", "application/json")
      .send({ technology: "x".repeat(70_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({
      error: { code: "payload_too_large", message: "请求内容过大" },
    });
  });

  it("maps malformed JSON to a 400 without leaking details", async () => {
    const app = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: unusedCourseService,
      learningService: unusedLearningService,
      checkService: unusedCheckService,
      taskService: unusedTaskService,
      exampleService: unusedExampleService,
      jobPlanService: unusedJobPlanService,
      promptSettings: unusedPromptSettingsService,
    });
    const response = await request(app)
      .post("/api/does-not-exist")
      .set("Content-Type", "application/json")
      .send("{not valid json");

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: "bad_request", message: "请求无效" },
    });
  });
});
