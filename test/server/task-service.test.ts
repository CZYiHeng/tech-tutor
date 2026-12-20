import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ModelError,
  type DefineTaskInput,
  type DefineTaskResult,
} from "../../src/server/ai/index.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import { createTaskService } from "../../src/server/services/task-service.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import { makeCourse, makeExplanationEvent } from "./fixtures.js";
import { FakeRubricReviewer } from "./fake-rubric-reviewer.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";

const COURSE_ID = "course-task-service-0001";
const DRAFT = {
  title: "设计一个方案",
  goal: "为场景设计方案。",
  deliverable: "一份设计文档。",
  constraints: ["不运行代码"],
  hints: ["先列约束"],
  criteria: ["说明目标", "说明取舍"],
  referencePoints: ["目标与边界", "替代方案与代价"],
};

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-task-service-"));
  store = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  await store.createCourse(makeCourse(COURSE_ID));
  await store.appendEvent(COURSE_ID, makeExplanationEvent("problem"));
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
        draft: DRAFT,
        meta: {
          model: "fake-model",
          promptId: "task.define",
          promptVersion: "1",
        },
      })),
  );
}

function makeService(
  tutorAI: FakeTutorAI,
  reviewer = new FakeRubricReviewer(),
) {
  return createTaskService({
    store,
    tutorAI,
    reviewer,
    generationLock: lock,
  });
}

describe("TaskService guards", () => {
  it("returns generation_in_progress while another generation holds the course lock", async () => {
    const lease = lock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();
    try {
      const service = makeService(makeAI());
      await expect(service.define(COURSE_ID, "problem")).rejects.toMatchObject({
        code: "generation_in_progress",
      });
    } finally {
      lease?.release();
    }
    const events = await store.readEvents(COURSE_ID);
    expect(events.events.filter((event) => event.type === "task.definition")).toHaveLength(0);
  });

  it("does not save a definition when the request is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const service = makeService(makeAI());

    await expect(
      service.define(COURSE_ID, "problem", { signal: controller.signal }),
    ).rejects.toMatchObject({
      name: "ModelError",
      code: "aborted",
    });
    const events = await store.readEvents(COURSE_ID);
    expect(events.events.some((event) => event.type === "task.definition")).toBe(false);
    expect(lock.tryAcquire(COURSE_ID)).not.toBeNull();
  });

  it("releases the lock and saves nothing when task generation fails", async () => {
    const service = makeService(
      makeAI(async () => {
        throw new ModelError("provider", "模型服务调用失败。");
      }),
    );

    await expect(service.define(COURSE_ID, "problem")).rejects.toMatchObject({
      code: "provider",
    });
    const events = await store.readEvents(COURSE_ID);
    expect(events.events.some((event) => event.type === "task.definition")).toBe(false);
    const lease = lock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();
    lease?.release();
  });

  it("does not save an attempt when the task reviewer fails", async () => {
    const service = makeService(
      makeAI(),
      new FakeRubricReviewer(async () => {
        throw new ModelError("provider", "评审服务失败。");
      }),
    );
    const definition = await service.define(COURSE_ID, "problem");

    await expect(
      service.attempt(COURSE_ID, definition.task.taskId, {
        type: "document",
        content: "设计文档",
      }),
    ).rejects.toMatchObject({
      name: "ModelError",
      code: "provider",
    });
    const events = await store.readEvents(COURSE_ID);
    expect(events.events.some((event) => event.type === "task.attempt")).toBe(false);
    const lease = lock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();
    lease?.release();
  });
});
