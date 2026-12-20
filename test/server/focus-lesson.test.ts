import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ModelError } from "../../src/server/ai/index.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import {
  createLearningService,
  type LearningService,
} from "../../src/server/services/learning-service.js";
import {
  createFileCourseStore,
  deriveCourseProgress,
  type CourseStore,
} from "../../src/server/store/index.js";
import {
  checkAttemptEventSchema,
  focusLessonEventSchema,
  type FocusLessonRequest,
  type LearningEvent,
} from "../../src/shared/index.js";
import {
  makeCheckAttemptEvent,
  makeCourse,
  makeCheckDefinitionEvent,
  makeExplanationEvent,
  makeTaskAttemptEvent,
  makeTaskDefinitionEvent,
} from "./fixtures.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";

const COURSE_ID = "course-focus-0001";
const CHECK_ID = "check-focus-0001";
const DEFINITION_EVENT_ID = "event-check-definition-focus-0001";
const ATTEMPT_ID = "event-check-attempt-focus-0001";
const FOCUS_EVENT_ID = "event-focus-lesson-0001";
const NOW = new Date("2026-12-15T00:00:00.000Z");
const FOCUS_META = {
  model: "fake-model",
  promptId: "focus.lesson",
  promptVersion: "1",
};
const TASK_ID = "task-focus-0001";
const TASK_DEFINITION_EVENT_ID = "event-task-definition-focus-0001";
const TASK_ATTEMPT_ID = "event-task-attempt-focus-0001";
const TASK_FOCUS_META = {
  model: "fake-model",
  promptId: "task.focus.lesson",
  promptVersion: "1",
};

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-focus-"));
  store = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  await store.createCourse(makeCourse(COURSE_ID));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeAttempt(
  includePlans = true,
): ReturnType<typeof checkAttemptEventSchema.parse> {
  const base = makeCheckAttemptEvent("problem", CHECK_ID, ATTEMPT_ID);
  if (base.type !== "check.attempt") {
    throw new Error("unexpected event type");
  }
  return checkAttemptEventSchema.parse({
    ...base,
    data: {
      ...base.data,
      review: {
        overall: "partial",
        criteria: [
          {
            criterion: "说清问题背景",
            result: "met",
            evidence: "答案提到消息积压。",
            comment: "背景说清了。",
            ...(includePlans
              ? {
                  learningPlan:
                    "把这条结论迁移到另一个排队场景，说明前提是否仍然成立。",
                }
              : {}),
          },
          {
            criterion: "说清旧办法为何不够",
            result: "partial",
            evidence: "答案提到了旧办法，但没有说明等待关系。",
            comment: "缺少对同步等待的说明。",
            ...(includePlans
              ? {
                  learningPlan:
                    "先对比同步调用和异步解耦，再补齐旧办法的具体代价。",
                }
              : {}),
          },
        ],
        feedback: "部分理解了背景，但还没有说清旧办法的代价。",
        nextStep: "补充同步等待的说明。",
      },
    },
  });
}

async function seedTarget(options: {
  readonly explanation?: boolean;
  readonly definition?: boolean;
  readonly plans?: boolean;
} = {}): Promise<void> {
  if (options.explanation !== false) {
    await store.appendEvent(COURSE_ID, {
      ...makeExplanationEvent("problem", "event-focus-explanation-0001"),
      data: { content: "## 当前讲解\n\n旧办法需要同步等待下游。" },
    });
  }
  if (options.definition !== false) {
    await store.appendEvent(
      COURSE_ID,
      makeCheckDefinitionEvent(
        "problem",
        CHECK_ID,
        DEFINITION_EVENT_ID,
        NOW.toISOString(),
      ),
    );
  }
  await store.appendEvent(COURSE_ID, makeAttempt(options.plans !== false));
}

function makeFocusAI(chunks: readonly string[]): FakeTutorAI {
  return new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    async () => ({
      meta: FOCUS_META,
      chunks: (async function* () {
        for (const chunk of chunks) yield chunk;
      })(),
    }),
  );
}

function makeService(ai: FakeTutorAI): LearningService {
  return createLearningService({
    store,
    tutorAI: ai,
    generationLock: lock,
    now: () => NOW,
    newId: () => FOCUS_EVENT_ID,
  });
}

async function seedTaskTarget(
  options: {
    readonly explanation?: boolean;
    readonly definition?: boolean;
    readonly plans?: boolean;
  } = {},
): Promise<void> {
  if (options.explanation !== false) {
    await store.appendEvent(COURSE_ID, {
      ...makeExplanationEvent("problem", "event-focus-task-explanation-0001"),
      data: { content: "## 当前讲解\n\n旧办法需要同步等待下游。" },
    });
  }
  if (options.definition !== false) {
    await store.appendEvent(
      COURSE_ID,
      makeTaskDefinitionEvent(
        "problem",
        TASK_ID,
        TASK_DEFINITION_EVENT_ID,
        NOW.toISOString(),
      ),
    );
  }
  const attempt = makeTaskAttemptEvent("problem", TASK_ID, TASK_ATTEMPT_ID);
  if (options.plans === false && attempt.type === "task.attempt") {
    await store.appendEvent(COURSE_ID, {
      ...attempt,
      data: {
        ...attempt.data,
        review: {
          ...attempt.data.review,
          criteria: attempt.data.review.criteria.map(
            ({ learningPlan: _plan, ...criterion }) => criterion,
          ),
        },
      },
    });
    return;
  }
  await store.appendEvent(COURSE_ID, attempt);
}

function makeTaskFocusAI(chunks: readonly string[]): FakeTutorAI {
  return new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async () => ({
      meta: TASK_FOCUS_META,
      chunks: (async function* () {
        for (const chunk of chunks) yield chunk;
      })(),
    }),
  );
}

const request: FocusLessonRequest = {
  attemptId: ATTEMPT_ID,
  criterionIndex: 0,
};

function expectLockReleased(): void {
  const lease = lock.tryAcquire(COURSE_ID);
  expect(lease).not.toBeNull();
  lease?.release();
}

async function readEvents(): Promise<LearningEvent[]> {
  return (await store.readEvents(COURSE_ID)).events;
}

describe("LearningService.focusLesson", () => {
  it("streams, saves, and renders an extension micro-lesson without changing progress", async () => {
    await seedTarget();
    const ai = makeFocusAI(["## 学习目标\n\n", "把结论迁移到新场景。"]);
    const service = makeService(ai);
    const beforeProgress = deriveCourseProgress(
      makeCourse(COURSE_ID),
      await readEvents(),
    );
    const order: string[] = [];
    const deltas: string[] = [];

    const result = await service.focusLesson(COURSE_ID, request, {
      onStart: () => order.push("start"),
      onDelta: (text) => {
        order.push("delta");
        deltas.push(text);
      },
    });

    expect(order).toEqual(["start", "delta", "delta"]);
    expect(deltas.join("")).toBe("## 学习目标\n\n把结论迁移到新场景。");
    expect(result.event).toEqual({
      id: FOCUS_EVENT_ID,
      at: NOW.toISOString(),
      unitId: "problem",
      type: "focus.lesson",
      data: {
        attemptId: ATTEMPT_ID,
        criterionIndex: 0,
        mode: "extend",
        criterion: "说清问题背景",
        learningPlan:
          "把这条结论迁移到另一个排队场景，说明前提是否仍然成立。",
        content: "## 学习目标\n\n把结论迁移到新场景。",
      },
      meta: FOCUS_META,
    });
    expect(result.html).toContain("<h2>学习目标</h2>");
    expect(result.html).toContain("<p>把结论迁移到新场景。</p>");
    expect((await readEvents()).filter((event) => event.type === "focus.lesson")).toHaveLength(1);

    const call = ai.focusLessonCalls[0];
    expect(call?.input).toMatchObject({
      mode: "extend",
      criterion: "说清问题背景",
      result: "met",
      submission: "我的答案",
      question: "Kafka 解决的是什么问题？",
      explanation: "## 当前讲解\n\n旧办法需要同步等待下游。",
    });
    expect(call?.input.learningPlan).toContain("迁移");
    expect(JSON.stringify(call?.input)).not.toContain("referencePoints");
    expect(JSON.stringify(call?.input)).not.toContain("异步解耦");

    const afterProgress = deriveCourseProgress(
      makeCourse(COURSE_ID),
      await readEvents(),
    );
    expect(afterProgress).toEqual(beforeProgress);
    expectLockReleased();
  });

  it("uses reinforcement mode for a partially met criterion", async () => {
    await seedTarget();
    const ai = makeFocusAI(["## 学习目标\n\n先补同步等待。"]);
    const service = makeService(ai);

    const result = await service.focusLesson(COURSE_ID, {
      attemptId: ATTEMPT_ID,
      criterionIndex: 1,
    });

    expect(result.event.data).toMatchObject({
      criterionIndex: 1,
      mode: "reinforce",
      criterion: "说清旧办法为何不够",
    });
    expect(ai.focusLessonCalls[0]?.input.mode).toBe("reinforce");
  });

  it("returns an existing micro-lesson without calling the model", async () => {
    await seedTarget();
    const attempt = makeAttempt();
    const existing = focusLessonEventSchema.parse({
      id: "event-focus-existing-0001",
      at: NOW.toISOString(),
      unitId: "problem",
      type: "focus.lesson",
      data: {
        attemptId: ATTEMPT_ID,
        criterionIndex: 0,
        mode: "extend",
        criterion: "说清问题背景",
        learningPlan: "把这条结论迁移到另一个排队场景。",
        content: "## 已有微课\n\n已保存内容。",
      },
      meta: FOCUS_META,
    });
    await store.appendEvent(COURSE_ID, existing);
    const ai = new FakeTutorAI();
    const service = makeService(ai);
    let started = false;

    const result = await service.focusLesson(COURSE_ID, request, {
      onStart: () => {
        started = true;
      },
    });

    expect(started).toBe(true);
    expect(result.event).toEqual(existing);
    expect(result.html).toContain("<h2>已有微课</h2>");
    expect(ai.focusLessonCalls).toHaveLength(0);
    expect((await readEvents()).filter((event) => event.type === "focus.lesson")).toHaveLength(1);
    expect(attempt.data.review.criteria[0]?.criterion).toBe("说清问题背景");
    expectLockReleased();
  });

  it("rejects missing targets, indexes, plans, and context", async () => {
    const ai = makeFocusAI(["不应调用"]);
    const service = makeService(ai);

    await expect(service.focusLesson(COURSE_ID, request)).rejects.toMatchObject({
      code: "focus_target_not_found",
    });

    await seedTarget();
    await expect(
      service.focusLesson(COURSE_ID, {
        attemptId: ATTEMPT_ID,
        criterionIndex: 5,
      }),
    ).rejects.toMatchObject({ code: "focus_target_not_found" });

    await rm(dataDir, { recursive: true, force: true });
    await store.createCourse(makeCourse(COURSE_ID));
    await seedTarget({ plans: false });
    await expect(service.focusLesson(COURSE_ID, request)).rejects.toMatchObject({
      code: "focus_plan_required",
    });

    await rm(dataDir, { recursive: true, force: true });
    await store.createCourse(makeCourse(COURSE_ID));
    await seedTarget({ explanation: false });
    await expect(service.focusLesson(COURSE_ID, request)).rejects.toMatchObject({
      code: "focus_context_missing",
    });
    expect(ai.focusLessonCalls).toHaveLength(0);
  });

  it("rejects generation while the course lock is held", async () => {
    await seedTarget();
    const lease = lock.tryAcquire(COURSE_ID);
    const ai = makeFocusAI(["不应调用"]);
    const service = makeService(ai);

    await expect(service.focusLesson(COURSE_ID, request)).rejects.toMatchObject({
      code: "generation_in_progress",
    });
    expect(ai.focusLessonCalls).toHaveLength(0);
    lease?.release();
    expectLockReleased();
  });

  it("does not save partial output when generation fails", async () => {
    await seedTarget();
    const ai = new FakeTutorAI(
      undefined,
      undefined,
      undefined,
      undefined,
      async () => ({
        meta: FOCUS_META,
        chunks: (async function* () {
          yield "半截微课";
          throw new ModelError("provider", "上游失败");
        })(),
      }),
    );
    const service = makeService(ai);

    await expect(service.focusLesson(COURSE_ID, request)).rejects.toMatchObject({
      code: "provider",
    });
    expect((await readEvents()).some((event) => event.type === "focus.lesson")).toBe(false);
    expectLockReleased();
  });

  it("discards the micro-lesson when the caller aborts mid-stream", async () => {
    await seedTarget();
    const controller = new AbortController();
    const service = makeService(makeFocusAI(["第一段", "第二段"]));

    await expect(
      service.focusLesson(COURSE_ID, request, {
        signal: controller.signal,
        onDelta: () => controller.abort(),
      }),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(controller.signal.aborted).toBe(true);
    expect((await readEvents()).some((event) => event.type === "focus.lesson")).toBe(false);
    expectLockReleased();
  });

  it("streams and saves a task-based micro-lesson without hidden reference points or progress changes", async () => {
    await seedTaskTarget();
    const ai = makeTaskFocusAI(["## 学习目标\n\n", "补上取舍理由。"]);
    const service = makeService(ai);
    const beforeProgress = deriveCourseProgress(
      makeCourse(COURSE_ID),
      await readEvents(),
    );

    const result = await service.focusLesson(COURSE_ID, {
      attemptId: TASK_ATTEMPT_ID,
      criterionIndex: 1,
    });

    expect(result.event).toEqual({
      id: FOCUS_EVENT_ID,
      at: NOW.toISOString(),
      unitId: "problem",
      type: "focus.lesson",
      data: {
        attemptId: TASK_ATTEMPT_ID,
        criterionIndex: 1,
        mode: "reinforce",
        criterion: "说明关键取舍及理由",
        learningPlan: "补充替代方案的代价比较，并说明为什么选择当前方案。",
        content: "## 学习目标\n\n补上取舍理由。",
      },
      meta: TASK_FOCUS_META,
    });
    expect(result.html).toContain("<h2>学习目标</h2>");
    expect(
      (await readEvents()).filter((event) => event.type === "focus.lesson"),
    ).toHaveLength(1);

    expect(ai.focusLessonCalls).toHaveLength(0);
    const call = ai.taskFocusLessonCalls[0];
    expect(call?.input).toMatchObject({
      mode: "reinforce",
      criterion: "说明关键取舍及理由",
      result: "partial",
      submission: "我的设计文档第一版。",
      explanation: "## 当前讲解\n\n旧办法需要同步等待下游。",
    });
    expect(call?.input.task.title).toBe("设计一个可落地的方案");
    expect(call?.input.task.criteria).toEqual([
      "说明方案目标与边界",
      "说明关键取舍及理由",
    ]);
    const serialized = JSON.stringify(call?.input);
    expect(serialized).not.toContain("referencePoints");
    expect(serialized).not.toContain("方案应明确服务对象与不做的范围");
    expect(serialized).not.toContain("应比较至少两个替代方案的代价");

    const afterProgress = deriveCourseProgress(
      makeCourse(COURSE_ID),
      await readEvents(),
    );
    expect(afterProgress).toEqual(beforeProgress);
    expectLockReleased();
  });

  it("returns an existing task micro-lesson without calling the model", async () => {
    await seedTaskTarget();
    const existing = focusLessonEventSchema.parse({
      id: "event-focus-task-existing-0001",
      at: NOW.toISOString(),
      unitId: "problem",
      type: "focus.lesson",
      data: {
        attemptId: TASK_ATTEMPT_ID,
        criterionIndex: 1,
        mode: "reinforce",
        criterion: "说明关键取舍及理由",
        learningPlan: "补充替代方案的代价比较，并说明为什么选择当前方案。",
        content: "## 已有微课\n\n已保存内容。",
      },
      meta: TASK_FOCUS_META,
    });
    await store.appendEvent(COURSE_ID, existing);
    const ai = new FakeTutorAI();
    const service = makeService(ai);

    const result = await service.focusLesson(COURSE_ID, {
      attemptId: TASK_ATTEMPT_ID,
      criterionIndex: 1,
    });

    expect(result.event).toEqual(existing);
    expect(result.html).toContain("<h2>已有微课</h2>");
    expect(ai.taskFocusLessonCalls).toHaveLength(0);
    expectLockReleased();
  });

  it("rejects task micro-lessons when the task definition, explanation, or plan is missing", async () => {
    const ai = makeTaskFocusAI(["不应调用"]);
    const service = makeService(ai);

    await seedTaskTarget({ definition: false });
    await expect(
      service.focusLesson(COURSE_ID, {
        attemptId: TASK_ATTEMPT_ID,
        criterionIndex: 0,
      }),
    ).rejects.toMatchObject({ code: "focus_context_missing" });

    await rm(dataDir, { recursive: true, force: true });
    await store.createCourse(makeCourse(COURSE_ID));
    await seedTaskTarget({ explanation: false });
    await expect(
      service.focusLesson(COURSE_ID, {
        attemptId: TASK_ATTEMPT_ID,
        criterionIndex: 0,
      }),
    ).rejects.toMatchObject({ code: "focus_context_missing" });

    await rm(dataDir, { recursive: true, force: true });
    await store.createCourse(makeCourse(COURSE_ID));
    await seedTaskTarget({ plans: false });
    await expect(
      service.focusLesson(COURSE_ID, {
        attemptId: TASK_ATTEMPT_ID,
        criterionIndex: 0,
      }),
    ).rejects.toMatchObject({ code: "focus_plan_required" });
    expect(ai.taskFocusLessonCalls).toHaveLength(0);
    expectLockReleased();
  });

  it("rejects task micro-lesson generation while the course lock is held", async () => {
    await seedTaskTarget();
    const lease = lock.tryAcquire(COURSE_ID);
    const ai = makeTaskFocusAI(["不应调用"]);
    const service = makeService(ai);

    await expect(
      service.focusLesson(COURSE_ID, {
        attemptId: TASK_ATTEMPT_ID,
        criterionIndex: 0,
      }),
    ).rejects.toMatchObject({ code: "generation_in_progress" });
    expect(ai.taskFocusLessonCalls).toHaveLength(0);
    lease?.release();
    expectLockReleased();
  });

  it("does not save a partial task micro-lesson when generation fails", async () => {
    await seedTaskTarget();
    const ai = new FakeTutorAI(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      async () => ({
        meta: TASK_FOCUS_META,
        chunks: (async function* () {
          yield "半截微课";
          throw new ModelError("provider", "上游失败");
        })(),
      }),
    );
    const service = makeService(ai);

    await expect(
      service.focusLesson(COURSE_ID, {
        attemptId: TASK_ATTEMPT_ID,
        criterionIndex: 0,
      }),
    ).rejects.toMatchObject({ code: "provider" });
    expect(
      (await readEvents()).some((event) => event.type === "focus.lesson"),
    ).toBe(false);
    expectLockReleased();
  });
});
