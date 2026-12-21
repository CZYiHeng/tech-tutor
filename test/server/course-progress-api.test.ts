import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUnavailableTutorAI } from "../../src/server/ai/index.js";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import {
  createCourseService,
  type CourseService,
} from "../../src/server/services/course-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import {
  courseDetailResponseSchema,
  courseResponseSchema,
} from "../../src/shared/index.js";
import {
  makeChatEvent,
  makeCheckAttemptEvent,
  makeCheckDefinitionEvent,
  makeCheckSkipEvent,
  makeCourse,
  makeExplanationEvent,
} from "./fixtures.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const COURSE_ID = "course-progress-0001";

let dataDir: string;
let store: CourseStore;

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

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-progress-api-"));
  store = createFileCourseStore(dataDir);
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function serviceFor(targetStore: CourseStore): CourseService {
  return createCourseService({
    store: targetStore,
    tutorAI: createUnavailableTutorAI(),
    generationLock: new InMemoryGenerationLock(),
  });
}

function appFor(courseService: CourseService): ReturnType<typeof createApp> {
  return createApp({
    modelSettings: makeTestModelSettings(loadConfig({})),
    courseService,
    learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
  });
}

describe("course progress API", () => {
  it("derives all unit statuses from stored events and progress", async () => {
    await store.createCourse(
      makeCourse(COURSE_ID, {
        progress: { currentUnitId: "mechanism", completedUnits: ["problem"] },
      }),
    );
    const problemCheck = makeCheckDefinitionEvent("problem");
    const implementationCheck = makeCheckDefinitionEvent("implementation");
    if (
      problemCheck.type !== "check.definition" ||
      implementationCheck.type !== "check.definition"
    ) {
      throw new Error("unexpected event type");
    }
    const events = [
      makeExplanationEvent("problem"),
      problemCheck,
      makeCheckAttemptEvent("problem", problemCheck.data.checkId),
      makeCheckSkipEvent("mechanism"),
      makeExplanationEvent("model"),
      implementationCheck,
    ];
    for (const event of events) {
      await store.appendEvent(COURSE_ID, event);
    }
    const app = appFor(serviceFor(store));

    const response = await request(app).get(`/api/courses/${COURSE_ID}`);

    expect(response.status).toBe(200);
    const detail = courseDetailResponseSchema.parse(response.body);
    expect(detail.progress.currentUnitId).toBe("mechanism");
    expect(detail.progress.completedUnits).toEqual(["problem"]);
    const units = new Map(
      detail.progress.units.map((unit) => [unit.unitId, unit]),
    );
    expect(units.get("problem")).toEqual({
      unitId: "problem",
      completed: true,
      explanationAvailable: true,
      checkStatus: "attempted",
      attemptCount: 1,
      latestCheckId: problemCheck.data.checkId,
      taskStatus: "not_started",
      taskAttemptCount: 0,
      latestTaskId: null,
    });
    expect(units.get("model")).toEqual({
      unitId: "model",
      completed: false,
      explanationAvailable: true,
      checkStatus: "not_started",
      attemptCount: 0,
      latestCheckId: null,
      taskStatus: "not_started",
      taskAttemptCount: 0,
      latestTaskId: null,
    });
    expect(units.get("mechanism")).toEqual({
      unitId: "mechanism",
      completed: false,
      explanationAvailable: false,
      checkStatus: "skipped",
      attemptCount: 0,
      latestCheckId: null,
      taskStatus: "not_started",
      taskAttemptCount: 0,
      latestTaskId: null,
    });
    expect(units.get("implementation")).toEqual({
      unitId: "implementation",
      completed: false,
      explanationAvailable: false,
      checkStatus: "defined",
      attemptCount: 0,
      latestCheckId: implementationCheck.data.checkId,
      taskStatus: "not_started",
      taskAttemptCount: 0,
      latestTaskId: null,
    });
    expect(units.get("boundary")?.checkStatus).toBe("not_started");
  });

  it("updates completion and current unit even after a skipped check", async () => {
    await store.createCourse(makeCourse(COURSE_ID));
    await store.appendEvent(COURSE_ID, makeExplanationEvent("problem"));
    await store.appendEvent(COURSE_ID, makeCheckSkipEvent("problem"));
    const app = appFor(serviceFor(store));

    const update = await request(app)
      .patch(`/api/courses/${COURSE_ID}/state`)
      .send({
        currentUnitId: "boundary",
        completedUnits: ["problem"],
      });

    expect(update.status).toBe(200);
    const updated = courseResponseSchema.parse(update.body).course;
    expect(updated.progress).toEqual({
      currentUnitId: "boundary",
      completedUnits: ["problem"],
    });

    const detailResponse = await request(app).get(`/api/courses/${COURSE_ID}`);
    const detail = courseDetailResponseSchema.parse(detailResponse.body);
    expect(detail.progress.currentUnitId).toBe("boundary");
    expect(detail.progress.completedUnits).toEqual(["problem"]);
    const problem = detail.progress.units.find((unit) => unit.unitId === "problem");
    expect(problem).toMatchObject({
      completed: true,
      explanationAvailable: true,
      checkStatus: "skipped",
    });

    const back = await request(app)
      .patch(`/api/courses/${COURSE_ID}/state`)
      .send({
        currentUnitId: "problem",
        completedUnits: ["problem"],
      });
    expect(back.status).toBe(200);
    expect(
      courseResponseSchema.parse(back.body).course.progress.currentUnitId,
    ).toBe("problem");
  });

  it("rejects invalid state updates", async () => {
    await store.createCourse(makeCourse(COURSE_ID));
    const app = appFor(serviceFor(store));

    const missingField = await request(app)
      .patch(`/api/courses/${COURSE_ID}/state`)
      .send({ currentUnitId: "problem" });
    expect(missingField.status).toBe(400);
    expect(missingField.body.error).toMatchObject({ code: "bad_request" });

    const duplicateUnits = await request(app)
      .patch(`/api/courses/${COURSE_ID}/state`)
      .send({
        currentUnitId: "problem",
        completedUnits: ["problem", "problem"],
      });
    expect(duplicateUnits.status).toBe(400);

    const badUnit = await request(app)
      .patch(`/api/courses/${COURSE_ID}/state`)
      .send({
        currentUnitId: "not-a-unit",
        completedUnits: [],
      });
    expect(badUnit.status).toBe(400);

    const missingCourse = await request(app)
      .patch("/api/courses/course-missing-0001/state")
      .send({ currentUnitId: "problem", completedUnits: [] });
    expect(missingCourse.status).toBe(404);
  });

  it("exports Markdown and can be read from a fresh store instance", async () => {
    await store.createCourse(makeCourse(COURSE_ID));
    const checkDefinition = makeCheckDefinitionEvent("problem");
    if (checkDefinition.type !== "check.definition") {
      throw new Error("unexpected event type");
    }
    const events = [
      makeExplanationEvent("problem"),
      makeChatEvent("problem"),
      checkDefinition,
      makeCheckAttemptEvent("problem", checkDefinition.data.checkId),
      makeCheckSkipEvent("problem", checkDefinition.data.checkId),
    ];
    for (const event of events) {
      await store.appendEvent(COURSE_ID, event);
    }
    const app = appFor(serviceFor(store));

    const response = await request(app).get(
      `/api/courses/${COURSE_ID}/export`,
    );

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/markdown");
    expect(response.headers["content-disposition"]).toContain(
      `filename="tech-tutor-${COURSE_ID}.md"`,
    );
    expect(response.text).toContain("## 课程大纲");
    expect(response.text.match(/^### 单元 /gm)).toHaveLength(5);
    expect(response.text).toContain("## 学习记录");
    expect(response.text).toContain("Kafka 解决的是什么问题？");
    expect(response.text).toContain("AI 反馈（按评分标准，不是客观验证）");
    expect(response.text).not.toContain("referencePoints");
    for (const point of checkDefinition.data.referencePoints) {
      expect(response.text).not.toContain(point);
    }

    // 模拟新进程：只共享数据目录，不共享原来的 Store 或 Service 实例。
    const freshStore = createFileCourseStore(dataDir);
    const freshApp = appFor(serviceFor(freshStore));
    const freshResponse = await request(freshApp).get(
      `/api/courses/${COURSE_ID}/export`,
    );
    expect(freshResponse.status).toBe(200);
    expect(freshResponse.text).toBe(response.text);
    expect(freshResponse.text.match(/^### 单元 /gm)).toHaveLength(5);
  });

  it("returns 404 JSON for a missing export", async () => {
    const app = appFor(serviceFor(store));

    const response = await request(app).get(
      "/api/courses/course-missing-0001/export",
    );

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body.error).toMatchObject({ code: "course_not_found" });
  });
});
