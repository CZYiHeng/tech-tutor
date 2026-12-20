import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ModelError,
  type ExampleInput,
  type ExampleResult,
} from "../../src/server/ai/index.js";
import { createExampleService } from "../../src/server/services/example-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import { deriveCourseProgress } from "../../src/server/store/progress.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import {
  makeCourse,
  makeExplanationEvent,
  makeTaskAttemptEvent,
  makeTaskDefinitionEvent,
} from "./fixtures.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";

const COURSE_ID = "course-example-service-0001";
const TASK_ID = "task-example-service-0001";
const EXAMPLE_CONTENT =
  "## 完整示例\n\n示例正文。\n\n## 推理过程\n\n推理说明。\n\n## 常见错误\n\n常见错误。\n\n## 对照评分标准\n\n对照说明。";
const EXAMPLE_META = {
  model: "fake-model",
  promptId: "example",
  promptVersion: "1",
};

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-example-service-"));
  store = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  await store.createCourse(makeCourse(COURSE_ID));
  await store.appendEvent(COURSE_ID, makeExplanationEvent("problem"));
  await store.appendEvent(
    COURSE_ID,
    makeTaskDefinitionEvent("problem", TASK_ID),
  );
  await store.appendEvent(
    COURSE_ID,
    makeTaskAttemptEvent("problem", TASK_ID),
  );
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeAI(
  handler?: (
    input: ExampleInput,
    options?: { readonly signal?: AbortSignal },
  ) => Promise<ExampleResult>,
): FakeTutorAI {
  return new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    handler ??
      (async () => ({
        meta: EXAMPLE_META,
        chunks: (async function* () {
          yield EXAMPLE_CONTENT;
        })(),
      })),
  );
}

function makeService(tutorAI: FakeTutorAI) {
  return createExampleService({ store, tutorAI, generationLock: lock });
}

async function readExampleEvents(courseId = COURSE_ID) {
  const events = await store.readEvents(courseId);
  return events.events.filter((event) => event.type === "example");
}

describe("ExampleService guards", () => {
  it("requires an existing design document task", async () => {
    const courseId = "course-example-no-task-0001";
    await store.createCourse(makeCourse(courseId));
    await store.appendEvent(courseId, makeExplanationEvent("problem"));
    const ai = makeAI();

    await expect(makeService(ai).generate(courseId, "problem")).rejects.toMatchObject(
      { code: "example_task_required" },
    );
    expect(ai.exampleCalls).toHaveLength(0);
  });

  it("requires a first task submission before generating", async () => {
    const courseId = "course-example-no-attempt-0001";
    await store.createCourse(makeCourse(courseId));
    await store.appendEvent(courseId, makeExplanationEvent("problem"));
    await store.appendEvent(
      courseId,
      makeTaskDefinitionEvent("problem", TASK_ID),
    );
    const ai = makeAI();

    await expect(makeService(ai).generate(courseId, "problem")).rejects.toMatchObject(
      { code: "example_attempt_required" },
    );
    expect(ai.exampleCalls).toHaveLength(0);
  });

  it("requires the current unit explanation", async () => {
    const courseId = "course-example-no-explanation-0001";
    await store.createCourse(makeCourse(courseId));
    await store.appendEvent(
      courseId,
      makeTaskDefinitionEvent("problem", TASK_ID),
    );
    await store.appendEvent(
      courseId,
      makeTaskAttemptEvent("problem", TASK_ID),
    );
    const ai = makeAI();

    await expect(makeService(ai).generate(courseId, "problem")).rejects.toMatchObject(
      { code: "explanation_required" },
    );
    expect(ai.exampleCalls).toHaveLength(0);
  });

  it("returns generation_in_progress while another generation holds the lock", async () => {
    const lease = lock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();
    try {
      const ai = makeAI();
      await expect(
        makeService(ai).generate(COURSE_ID, "problem"),
      ).rejects.toMatchObject({ code: "generation_in_progress" });
      expect(ai.exampleCalls).toHaveLength(0);
    } finally {
      lease?.release();
    }
    expect(await readExampleEvents()).toHaveLength(0);
  });

  it("does not save an example when the request is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const ai = makeAI();

    await expect(
      makeService(ai).generate(COURSE_ID, "problem", {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "ModelError", code: "aborted" });
    expect(ai.exampleCalls).toHaveLength(0);
    expect(await readExampleEvents()).toHaveLength(0);
    const lease = lock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();
    lease?.release();
  });
});

describe("ExampleService generation", () => {
  it("generates and stores a safely rendered example from public task fields", async () => {
    const ai = makeAI(async () => ({
      meta: EXAMPLE_META,
      chunks: (async function* () {
        yield "## 完整示例\n\n<script>alert(1)</script>\n\n示例正文。";
      })(),
    }));
    const result = await makeService(ai).generate(COURSE_ID, "problem");

    expect(result.created).toBe(true);
    expect(result.event.type).toBe("example");
    expect(result.event.id).toMatch(/^[a-z0-9-]{8,64}$/);
    expect(result.event.data.taskId).toBe(TASK_ID);
    expect(result.event.meta).toEqual(EXAMPLE_META);
    expect(result.html).toContain("<h2>完整示例</h2>");
    expect(result.html).not.toContain("<script>");
    expect(result.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");

    expect(ai.exampleCalls).toHaveLength(1);
    const input = ai.exampleCalls[0]?.input;
    expect(input?.explanation).toBe("一段讲解");
    expect(input?.task).toMatchObject({
      title: "设计一个可落地的方案",
      criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
    });
    const serialized = JSON.stringify(input);
    expect(serialized).not.toContain("referencePoints");
    expect(serialized).not.toContain("方案应明确服务对象与不做的范围");
    expect(serialized).not.toContain("应比较至少两个替代方案的代价");

    const stored = await readExampleEvents();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.data.taskId).toBe(TASK_ID);
  });

  it("returns an existing example without calling the model again", async () => {
    const ai = makeAI();
    const service = makeService(ai);
    const first = await service.generate(COURSE_ID, "problem");
    const second = await service.generate(COURSE_ID, "problem");

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.event.id).toBe(first.event.id);
    expect(second.html).toBe(first.html);
    expect(ai.exampleCalls).toHaveLength(1);
    expect(await readExampleEvents()).toHaveLength(1);
  });

  it("saves nothing and releases the lock when generation fails or returns empty content", async () => {
    const failing = makeService(
      makeAI(async () => {
        throw new ModelError("provider", "模型服务调用失败。");
      }),
    );
    await expect(failing.generate(COURSE_ID, "problem")).rejects.toMatchObject({
      code: "provider",
    });
    expect(await readExampleEvents()).toHaveLength(0);
    const leaseAfterFailure = lock.tryAcquire(COURSE_ID);
    expect(leaseAfterFailure).not.toBeNull();
    leaseAfterFailure?.release();

    const empty = makeService(
      makeAI(async () => ({
        meta: EXAMPLE_META,
        chunks: (async function* () {
          yield "   ";
        })(),
      })),
    );
    await expect(empty.generate(COURSE_ID, "problem")).rejects.toMatchObject({
      name: "ModelError",
      code: "invalid_response",
    });
    expect(await readExampleEvents()).toHaveLength(0);
    const leaseAfterEmpty = lock.tryAcquire(COURSE_ID);
    expect(leaseAfterEmpty).not.toBeNull();
    leaseAfterEmpty?.release();
  });

  it("does not change check state, task state, or completion progress", async () => {
    const courseBefore = await store.readCourse(COURSE_ID);
    if (!courseBefore) throw new Error("course missing");
    const eventsBefore = await store.readEvents(COURSE_ID);
    const progressBefore = deriveCourseProgress(
      courseBefore,
      eventsBefore.events,
    );

    await makeService(makeAI()).generate(COURSE_ID, "problem");

    const eventsAfter = await store.readEvents(COURSE_ID);
    const progressAfter = deriveCourseProgress(
      courseBefore,
      eventsAfter.events,
    );
    expect(progressAfter).toEqual(progressBefore);
    expect(
      progressAfter.units.find((unit) => unit.unitId === "problem"),
    ).toMatchObject({
      explanationAvailable: true,
      checkStatus: "not_started",
      attemptCount: 0,
      taskStatus: "attempted",
      taskAttemptCount: 1,
      completed: false,
    });
  });
});
