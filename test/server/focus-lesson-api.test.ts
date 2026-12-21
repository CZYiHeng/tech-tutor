import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import type { CourseService } from "../../src/server/services/course-service.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import { ServiceError } from "../../src/server/services/errors.js";
import type { ClientLearningEvent, FocusLessonRequest } from "../../src/shared/index.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const COURSE_ID = "course-focus-api-0001";
const ATTEMPT_ID = "event-check-attempt-focus-api-0001";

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

function makeFocusEvent(): ClientLearningEvent {
  return {
    id: "event-focus-api-0001",
    at: "2026-12-15T00:00:00.000Z",
    unitId: "problem",
    type: "focus.lesson",
    data: {
      attemptId: ATTEMPT_ID,
      criterionIndex: 0,
      mode: "extend",
      criterion: "说清问题背景",
      learningPlan: "把这条结论迁移到另一个排队场景。",
      content: "## 学习目标\n\n已生成微课。",
    },
    meta: {
      model: "fake-model",
      promptId: "focus.lesson",
      promptVersion: "1",
    },
  };
}

function makeApp(options: {
  readonly fail?: ServiceError;
  readonly calls?: Array<{
    readonly courseId: string;
    readonly input: FocusLessonRequest;
  }>;
} = {}): ReturnType<typeof createApp> {
  const learningService: LearningService = {
    explain: async () => {
      throw new Error("explain should not be called");
    },
    chat: async () => {
      throw new Error("chat should not be called");
    },
    focusLesson: async (courseId, input, handlers = {}) => {
      options.calls?.push({ courseId, input });
      if (options.fail) throw options.fail;
      handlers.onStart?.();
      handlers.onDelta?.("## 学习目标\n\n");
      handlers.onDelta?.("已生成微课。");
      return {
        event: makeFocusEvent(),
        html: "<h2>学习目标</h2><p>已生成微课。</p>",
      };
    },
    glossary: async () => {
      throw new Error("glossary should not be called");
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

interface ParsedSseEvent {
  readonly event: string;
  readonly data: unknown;
}

function parseSse(text: string): ParsedSseEvent[] {
  return text
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      let event = "";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          event = line.slice("event:".length).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice("data:".length).trimStart());
        }
      }
      return { event, data: JSON.parse(dataLines.join("\n")) as unknown };
    });
}

describe("focus lesson SSE API", () => {
  it("streams deltas and a done event for a valid target", async () => {
    const calls: Array<{
      readonly courseId: string;
      readonly input: FocusLessonRequest;
    }> = [];
    const app = makeApp({ calls });

    const response = await request(app)
      .post(`/api/courses/${COURSE_ID}/focus-lessons`)
      .send({ attemptId: ATTEMPT_ID, criterionIndex: 0 });

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual([
      "delta",
      "delta",
      "done",
    ]);
    expect(events[2]?.data).toMatchObject({
      event: { type: "focus.lesson", id: "event-focus-api-0001" },
      html: "<h2>学习目标</h2><p>已生成微课。</p>",
    });
    expect(calls).toEqual([
      {
        courseId: COURSE_ID,
        input: { attemptId: ATTEMPT_ID, criterionIndex: 0 },
      },
    ]);
  });

  it("validates the request body", async () => {
    const calls: Array<{
      readonly courseId: string;
      readonly input: FocusLessonRequest;
    }> = [];
    const app = makeApp({ calls });

    const response = await request(app)
      .post(`/api/courses/${COURSE_ID}/focus-lessons`)
      .send({ attemptId: ATTEMPT_ID });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("bad_request");
    expect(calls).toHaveLength(0);
  });

  it("returns a stable JSON error before a stream starts", async () => {
    const app = makeApp({
      fail: new ServiceError(
        "focus_target_not_found",
        "找不到对应的自检反馈或评分标准。",
      ),
    });

    const response = await request(app)
      .post(`/api/courses/${COURSE_ID}/focus-lessons`)
      .send({ attemptId: ATTEMPT_ID, criterionIndex: 0 });

    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({
      code: "focus_target_not_found",
    });
  });
});
