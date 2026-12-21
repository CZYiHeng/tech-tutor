import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.js";
import { ModelError } from "../../src/server/ai/index.js";
import { loadConfig } from "../../src/server/config.js";
import type { CourseService } from "../../src/server/services/course-service.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import { ServiceError } from "../../src/server/services/errors.js";
import {
  glossaryResponseSchema,
  type LearningEventOfType,
} from "../../src/shared/index.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const COURSE_ID = "course-glossary-api-0001";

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

const glossaryEvent: LearningEventOfType<"glossary"> = {
  id: "event-glossary-api-0001",
  at: "2026-12-15T00:00:00.000Z",
  type: "glossary",
  data: {
    terms: [
      {
        term: "std::mutex",
        definition: "互斥量，用来保护临界区。",
        role: "让同一时刻只有一个线程进入被保护的代码。",
        problem: "避免多个线程无同步地修改同一份共享数据。",
      },
    ],
  },
  meta: {
    model: "fake-model",
    promptId: "glossary",
    promptVersion: "1",
  },
};

function makeApp(options: {
  readonly created?: boolean;
  readonly fail?: unknown;
  readonly calls?: Array<{
    readonly courseId: string;
    readonly regenerate?: boolean;
  }>;
} = {}): ReturnType<typeof createApp> {
  const learningService: LearningService = {
    explain: async () => {
      throw new Error("explain should not be called");
    },
    chat: async () => {
      throw new Error("chat should not be called");
    },
    focusLesson: async () => {
      throw new Error("focusLesson should not be called");
    },
    glossary: async (courseId, requestOptions = {}) => {
      options.calls?.push({
        courseId,
        ...(requestOptions.regenerate === undefined
          ? {}
          : { regenerate: requestOptions.regenerate }),
      });
      if (options.fail) throw options.fail;
      return {
        event: glossaryEvent,
        created: options.created ?? true,
      };
    },
  };
  return createApp({
    modelSettings: makeTestModelSettings(loadConfig({})),
    courseService: unusedCourseService,
    learningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
  });
}

describe("glossary API", () => {
  it("generates a glossary with POST and returns 201 for a new event", async () => {
    const calls: Array<{ readonly courseId: string; readonly regenerate?: boolean }> = [];
    const app = makeApp({ calls });

    const response = await request(app).post(`/api/courses/${COURSE_ID}/glossary`);

    expect(response.status).toBe(201);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(glossaryResponseSchema.parse(response.body)).toEqual({
      event: glossaryEvent,
    });
    expect(calls).toEqual([{ courseId: COURSE_ID }]);
  });

  it("returns 200 when POST finds an existing glossary", async () => {
    const app = makeApp({ created: false });
    const response = await request(app).post(`/api/courses/${COURSE_ID}/glossary`);
    expect(response.status).toBe(200);
    expect(response.body.event.id).toBe(glossaryEvent.id);
  });

  it("regenerates with PUT and passes the regenerate flag", async () => {
    const calls: Array<{ readonly courseId: string; readonly regenerate?: boolean }> = [];
    const app = makeApp({ calls });

    const response = await request(app).put(`/api/courses/${COURSE_ID}/glossary`);

    expect(response.status).toBe(200);
    expect(glossaryResponseSchema.safeParse(response.body).success).toBe(true);
    expect(calls).toEqual([{ courseId: COURSE_ID, regenerate: true }]);
  });

  it("rejects an invalid course id", async () => {
    const app = makeApp();
    const response = await request(app).post("/api/courses/bad/glossary");
    expect(response.status).toBe(400);
  });

  it("maps missing course and generation lock errors", async () => {
    const missing = makeApp({
      fail: new ServiceError("course_not_found", "课程不存在。"),
    });
    const missingResponse = await request(missing).post(
      `/api/courses/${COURSE_ID}/glossary`,
    );
    expect(missingResponse.status).toBe(404);
    expect(missingResponse.body).toMatchObject({
      error: { code: "course_not_found" },
    });

    const locked = makeApp({
      fail: new ServiceError(
        "generation_in_progress",
        "课程正在生成内容，请稍后再试。",
      ),
    });
    const lockedResponse = await request(locked).post(
      `/api/courses/${COURSE_ID}/glossary`,
    );
    expect(lockedResponse.status).toBe(409);
    expect(lockedResponse.body).toMatchObject({
      error: { code: "generation_in_progress" },
    });
  });

  it("maps invalid model output", async () => {
    const app = makeApp({
      fail: new ModelError("invalid_response", "模型返回的关键词表不符合要求。"),
    });
    const response = await request(app).post(
      `/api/courses/${COURSE_ID}/glossary`,
    );
    expect(response.status).toBe(502);
    expect(response.body).toMatchObject({
      error: { code: "model_invalid_response" },
    });
  });
});
