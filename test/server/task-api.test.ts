import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type DefineTaskInput,
  type DefineTaskResult,
  type TutorAI,
} from "../../src/server/ai/index.js";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createCourseService } from "../../src/server/services/course-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import { createTaskService } from "../../src/server/services/task-service.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import {
  checkAttemptInputSchema,
  courseDetailResponseSchema,
  taskAttemptResponseSchema,
  taskSkipResponseSchema,
  taskSpecResponseSchema,
  type ReviewRequest,
  type RubricReviewer,
  type RubricReviewOutcome,
  type TaskDraft,
} from "../../src/shared/index.js";
import { makeCourse, makeExplanationEvent } from "./fixtures.js";
import { FakeRubricReviewer, makeReviewResult } from "./fake-rubric-reviewer.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const COURSE_ID = "course-task-0001";
const NOW = new Date("2026-12-15T00:00:00.000Z");
const TASK_META = {
  model: "fake-model",
  promptId: "task.define",
  promptVersion: "1",
};
const REVIEW_META = {
  model: "fake-model",
  promptId: "task.review",
  promptVersion: "1",
};
const TASK_DRAFT: TaskDraft = {
  title: "设计消息积压处理方案",
  goal: "为高峰期消息积压设计一个可落地的处理方案。",
  deliverable: "一份包含目标、方案比较、取舍和验证方式的设计文档。",
  constraints: ["不要运行代码", "至少比较一个替代方案"],
  hints: ["先列出处理目标和限制"],
  criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
  referencePoints: ["明确指出目标与边界", "比较替代方案并解释取舍"],
};

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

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
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-task-api-"));
  store = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  await store.createCourse(makeCourse(COURSE_ID));
  await store.appendEvent(COURSE_ID, {
    ...makeExplanationEvent("problem"),
    data: { content: "## 当前讲解\n\n讲解正文。" },
  });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeAI(
  handler?: (
    input: DefineTaskInput,
    options?: { readonly signal?: AbortSignal },
  ) => Promise<DefineTaskResult>,
): FakeTutorAI {
  return new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    handler ??
      (async () => ({
        draft: TASK_DRAFT,
        meta: TASK_META,
      })),
  );
}

function makeReviewer(
  handler?: (
    input: ReviewRequest,
    options?: { readonly signal?: AbortSignal },
  ) => Promise<RubricReviewOutcome>,
): FakeRubricReviewer {
  return new FakeRubricReviewer(
    handler ??
      (async (input) => ({
        review: makeReviewResult(input.criteria),
        meta: REVIEW_META,
      })),
  );
}

function makeApp(
  tutorAI: TutorAI,
  reviewer: RubricReviewer = makeReviewer(),
): ReturnType<typeof createApp> {
  const taskService = createTaskService({
    store,
    tutorAI,
    reviewer,
    generationLock: lock,
    now: () => NOW,
  });
  const courseService = createCourseService({
    store,
    tutorAI,
    generationLock: lock,
  });
  return createApp({
    modelSettings: makeTestModelSettings(loadConfig({})),
    courseService,
    learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
  });
}

function taskPath(courseId = COURSE_ID, unit = "problem"): string {
  return `/api/courses/${courseId}/units/${unit}/task`;
}

function attemptPath(taskId: string, courseId = COURSE_ID): string {
  return `/api/courses/${courseId}/tasks/${taskId}/attempts`;
}

function skipPath(courseId = COURSE_ID, unit = "problem"): string {
  return `/api/courses/${courseId}/units/${unit}/task/skip`;
}

async function defineThroughApi(app: ReturnType<typeof createApp>) {
  const response = await request(app).post(taskPath()).send({});
  expect(response.status).toBe(201);
  return taskSpecResponseSchema.parse(response.body).task;
}

describe("task API", () => {
  it("creates a task without exposing hidden reference points", async () => {
    const ai = makeAI();
    const app = makeApp(ai);

    const response = await request(app).post(taskPath()).send({});

    expect(response.status).toBe(201);
    expect(response.headers["content-type"]).toContain("application/json");
    const task = taskSpecResponseSchema.parse(response.body).task;
    expect(task).toMatchObject({
      title: TASK_DRAFT.title,
      goal: TASK_DRAFT.goal,
      deliverable: TASK_DRAFT.deliverable,
      constraints: TASK_DRAFT.constraints,
      hints: TASK_DRAFT.hints,
      criteria: TASK_DRAFT.criteria,
    });
    expect(response.body).not.toHaveProperty("task.referencePoints");
    for (const point of TASK_DRAFT.referencePoints) {
      expect(response.text).not.toContain(point);
    }
    expect(ai.defineTaskCalls).toHaveLength(1);
  });

  it("returns the existing task without calling the model again", async () => {
    const ai = makeAI();
    const app = makeApp(ai);
    const first = await defineThroughApi(app);

    const again = await request(app).post(taskPath()).send({});

    expect(again.status).toBe(200);
    expect(taskSpecResponseSchema.parse(again.body).task).toEqual(first);
    expect(ai.defineTaskCalls).toHaveLength(1);
  });

  it("submits a document, reviews it, and reports feedback without changing check state", async () => {
    const app = makeApp(makeAI());
    const task = await defineThroughApi(app);

    const response = await request(app)
      .post(attemptPath(task.taskId))
      .send({
        submission: { type: "document", content: "我的设计文档。" },
      });

    expect(response.status).toBe(201);
    const result = taskAttemptResponseSchema.parse(response.body);
    expect(result.assessment).toBe("feedback");
    expect(result.event.type).toBe("task.attempt");
    expect(result.event.data.taskId).toBe(task.taskId);
    expect(result.event.data.review.criteria).toHaveLength(
      TASK_DRAFT.criteria.length,
    );
    expect(result.event.data.submission).toEqual({
      type: "document",
      content: "我的设计文档。",
    });
    expect(response.text).not.toContain("referencePoints");
    for (const point of TASK_DRAFT.referencePoints) {
      expect(response.text).not.toContain(point);
    }

    const detailResponse = await request(app).get(`/api/courses/${COURSE_ID}`);
    const detail = courseDetailResponseSchema.parse(detailResponse.body);
    const unit = detail.progress.units.find(
      (item) => item.unitId === "problem",
    );
    expect(unit).toMatchObject({
      taskStatus: "attempted",
      taskAttemptCount: 1,
      latestTaskId: task.taskId,
      checkStatus: "not_started",
      attemptCount: 0,
      latestCheckId: null,
    });
    expect(response.text).not.toContain("客观验证");
  });

  it("rejects text submission for a task and document submission for a check", async () => {
    const app = makeApp(makeAI());
    const task = await defineThroughApi(app);

    const textForTask = await request(app)
      .post(attemptPath(task.taskId))
      .send({ submission: { type: "text", content: "文本提交" } });
    expect(textForTask.status).toBe(400);

    expect(
      checkAttemptInputSchema.safeParse({
        submission: { type: "document", content: "设计文档" },
      }).success,
    ).toBe(false);
  });

  it("returns task_not_found for an unknown task and explanation_required without a lecture", async () => {
    const app = makeApp(makeAI());
    const missing = await request(app)
      .post(attemptPath("task-missing-0001"))
      .send({ submission: { type: "document", content: "设计文档" } });
    expect(missing.status).toBe(404);
    expect(missing.body.error).toMatchObject({ code: "task_not_found" });

    const otherCourse = "course-task-0002";
    await store.createCourse(makeCourse(otherCourse));
    const noLecture = await request(app).post(taskPath(otherCourse)).send({});
    expect(noLecture.status).toBe(409);
    expect(noLecture.body.error).toMatchObject({ code: "explanation_required" });
  });

  it("supports skip, resume and skip override", async () => {
    const app = makeApp(makeAI());

    const skipBefore = await request(app).post(skipPath()).send({});
    expect(skipBefore.status).toBe(201);
    const skipEvent = taskSkipResponseSchema.parse(skipBefore.body).event;
    expect(skipEvent.data.taskId).toBeNull();

    const task = await defineThroughApi(app);
    const detailResponse = await request(app).get(`/api/courses/${COURSE_ID}`);
    const detail = courseDetailResponseSchema.parse(detailResponse.body);
    expect(
      detail.progress.units.find((unit) => unit.unitId === "problem"),
    ).toMatchObject({
      taskStatus: "defined",
      latestTaskId: task.taskId,
    });

    const skipAfter = await request(app).post(skipPath()).send({});
    expect(skipAfter.status).toBe(201);
    expect(
      taskSkipResponseSchema.parse(skipAfter.body).event.data.taskId,
    ).toBe(task.taskId);

    const skippedDetail = await request(app).get(`/api/courses/${COURSE_ID}`);
    expect(
      courseDetailResponseSchema
        .parse(skippedDetail.body)
        .progress.units.find((unit) => unit.unitId === "problem")?.taskStatus,
    ).toBe("skipped");
  });

  it("does not save an attempt when review fails or returns mismatched criteria", async () => {
    const app = makeApp(
      makeAI(),
      makeReviewer(async (input) => ({
        review: makeReviewResult(["被改写的标准"]),
        meta: REVIEW_META,
      })),
    );
    const task = await defineThroughApi(app);

    const response = await request(app)
      .post(attemptPath(task.taskId))
      .send({ submission: { type: "document", content: "设计文档" } });

    expect(response.status).toBe(502);
    expect(response.body.error).toMatchObject({
      code: "model_invalid_response",
    });
    const detailResponse = await request(app).get(`/api/courses/${COURSE_ID}`);
    const detail = courseDetailResponseSchema.parse(detailResponse.body);
    const unit = detail.progress.units.find(
      (item) => item.unitId === "problem",
    );
    expect(unit?.taskStatus).toBe("defined");
    expect(unit?.taskAttemptCount).toBe(0);
    // 评审失败时不应留下 task.attempt 事件。
    expect(detail.activities.filter((event) => event.type === "task.attempt")).toHaveLength(0);
  });
});
