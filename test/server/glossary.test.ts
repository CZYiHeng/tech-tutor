import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ModelError } from "../../src/server/ai/index.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import { createCourseService } from "../../src/server/services/course-service.js";
import {
  createLearningService,
} from "../../src/server/services/learning-service.js";
import {
  createFileCourseStore,
  deriveCourseProgress,
  type CourseStore,
} from "../../src/server/store/index.js";
import {
  glossaryEventSchema,
  type GlossaryTerms,
  type LearningEvent,
} from "../../src/shared/index.js";
import {
  makeCourse,
  makeExplanationEvent,
  makeGlossaryEvent,
} from "./fixtures.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";

const COURSE_ID = "course-glossary-0001";
const NOW = new Date("2026-12-15T00:00:00.000Z");
const META = {
  model: "fake-model",
  promptId: "glossary",
  promptVersion: "1",
};

const GLOSSARY: GlossaryTerms = {
  terms: [
    {
      term: "std::mutex",
      definition: "互斥量，用来保护临界区。",
      role: "让同一时刻只有一个线程进入被保护的代码。",
      problem: "避免多个线程无同步地修改同一份共享数据。",
    },
    {
      term: "RAII",
      definition: "资源获取即初始化。",
      role: "让资源随对象生命周期自动释放。",
      problem: "避免异常或提前返回时忘记释放资源。",
    },
  ],
};

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-glossary-"));
  store = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  await store.createCourse(makeCourse(COURSE_ID));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeAI(
  handler = async () => ({ glossary: GLOSSARY, meta: META }),
): FakeTutorAI {
  return new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    handler,
  );
}

function makeService(ai: FakeTutorAI) {
  return createLearningService({
    store,
    tutorAI: ai,
    generationLock: lock,
    now: () => NOW,
    newId: () => randomUUID(),
  });
}

async function addExplanation(
  unitId: "problem" | "model" | "mechanism" | "implementation" | "boundary",
  content: string,
  id = randomUUID(),
): Promise<void> {
  const event: LearningEvent = makeExplanationEvent(
    unitId,
    id,
    NOW.toISOString(),
    content,
  );
  await store.appendEvent(COURSE_ID, event);
}

async function glossaryEvents() {
  const events = await store.readEvents(COURSE_ID);
  return events.events.filter((event) => event.type === "glossary");
}

describe("LearningService.glossary", () => {
  it("generates and appends a course-level glossary event", async () => {
    await addExplanation("problem", "较早的问题单元讲解", "event-explanation-problem-0001");
    await addExplanation("problem", "最新的问题单元讲解", "event-explanation-problem-0002");
    const ai = makeAI();
    const service = makeService(ai);
    const controller = new AbortController();

    const result = await service.glossary(COURSE_ID, {
      signal: controller.signal,
    });

    expect(result.created).toBe(true);
    expect(result.event.type).toBe("glossary");
    expect(result.event.data.terms).toEqual(GLOSSARY.terms);
    expect(result.event.data.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(result.event.meta).toEqual(META);
    expect("unitId" in result.event).toBe(false);
    expect(glossaryEventSchema.safeParse(result.event).success).toBe(true);
    expect(ai.glossaryCalls).toHaveLength(1);
    expect(ai.glossaryCalls[0]?.signal).toBe(controller.signal);

    const input = ai.glossaryCalls[0]?.input;
    expect(input?.outline.title).toBe(makeCourse(COURSE_ID).outline.title);
    expect(input?.units).toHaveLength(5);
    expect(input?.units[0]).toEqual({
      unitId: "problem",
      explanation: "最新的问题单元讲解",
    });
    expect(input?.units[1]).toEqual({ unitId: "model", explanation: null });
    expect(await glossaryEvents()).toHaveLength(1);
  });

  it("returns the existing glossary without calling the model", async () => {
    const ai = makeAI();
    const service = makeService(ai);

    const first = await service.glossary(COURSE_ID);
    const second = await service.glossary(COURSE_ID);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.event.id).toBe(first.event.id);
    expect(ai.glossaryCalls).toHaveLength(1);
    expect(await glossaryEvents()).toHaveLength(1);
  });

  it("regenerates an existing glossary that has no source fingerprint", async () => {
    await store.appendEvent(
      COURSE_ID,
      makeGlossaryEvent("event-glossary-legacy-0001"),
    );
    const ai = makeAI();
    const service = makeService(ai);

    const result = await service.glossary(COURSE_ID);

    expect(result.created).toBe(true);
    expect(ai.glossaryCalls).toHaveLength(1);
    expect(result.event.id).not.toBe("event-glossary-legacy-0001");
    expect(await glossaryEvents()).toHaveLength(2);
  });

  it("regenerates by appending a new event and uses the latest explanations", async () => {
    const ai = makeAI();
    const service = makeService(ai);

    const first = await service.glossary(COURSE_ID);
    await addExplanation("model", "更新后的模型单元讲解");
    const second = await service.glossary(COURSE_ID, { regenerate: true });

    expect(second.created).toBe(true);
    expect(second.event.id).not.toBe(first.event.id);
    expect(ai.glossaryCalls).toHaveLength(2);
    expect(ai.glossaryCalls[1]?.input.units[1]?.explanation).toBe(
      "更新后的模型单元讲解",
    );
    expect(await glossaryEvents()).toHaveLength(2);
  });

  it("automatically refreshes when the source changed without a force flag", async () => {
    const ai = makeAI();
    const service = makeService(ai);

    const first = await service.glossary(COURSE_ID);
    await addExplanation("model", "新的模型单元讲解");
    const second = await service.glossary(COURSE_ID);

    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(second.event.id).not.toBe(first.event.id);
    expect(ai.glossaryCalls).toHaveLength(2);
    expect(ai.glossaryCalls[1]?.input.units[1]?.explanation).toBe(
      "新的模型单元讲解",
    );
    expect(await glossaryEvents()).toHaveLength(2);
  });

  it("truncates each latest explanation to the input limit", async () => {
    await addExplanation("mechanism", "x".repeat(9000));
    const ai = makeAI();
    const service = makeService(ai);

    await service.glossary(COURSE_ID);

    expect(ai.glossaryCalls[0]?.input.units[2]?.explanation?.length).toBe(8000);
  });

  it("can generate before any explanation exists", async () => {
    const ai = makeAI();
    const service = makeService(ai);

    const result = await service.glossary(COURSE_ID);

    expect(result.created).toBe(true);
    expect(ai.glossaryCalls[0]?.input.units.every((unit) => unit.explanation === null)).toBe(true);
  });

  it("reports a missing course", async () => {
    const service = makeService(makeAI());

    await expect(service.glossary("course-missing-0001")).rejects.toMatchObject({
      code: "course_not_found",
    });
  });

  it("respects the course generation lock", async () => {
    const ai = makeAI();
    const service = makeService(ai);
    const lease = lock.tryAcquire(COURSE_ID);
    if (!lease) throw new Error("test lock could not be acquired");

    try {
      await expect(service.glossary(COURSE_ID)).rejects.toMatchObject({
        code: "generation_in_progress",
      });
      expect(ai.glossaryCalls).toHaveLength(0);
    } finally {
      lease.release();
    }
  });

  it("does not save on model failure, cancellation, or invalid output", async () => {
    const failing = makeService(
      makeAI(async () => {
        throw new ModelError("provider", "模型服务调用失败。");
      }),
    );
    await expect(failing.glossary(COURSE_ID)).rejects.toMatchObject({
      code: "provider",
    });
    expect(await glossaryEvents()).toHaveLength(0);

    const controller = new AbortController();
    controller.abort();
    const canceled = makeService(makeAI());
    await expect(
      canceled.glossary(COURSE_ID, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(await glossaryEvents()).toHaveLength(0);

    const invalid = makeService(
      makeAI(async () => ({
        glossary: { terms: [] } as unknown as GlossaryTerms,
        meta: META,
      })),
    );
    await expect(invalid.glossary(COURSE_ID)).rejects.toMatchObject({
      code: "invalid_response",
    });
    expect(await glossaryEvents()).toHaveLength(0);
  });

  it("keeps the old glossary when regeneration fails", async () => {
    const ai = makeAI();
    const service = makeService(ai);
    const first = await service.glossary(COURSE_ID);

    const failing = makeService(
      makeAI(async () => {
        throw new ModelError("provider", "模型服务调用失败。");
      }),
    );
    await expect(
      failing.glossary(COURSE_ID, { regenerate: true }),
    ).rejects.toMatchObject({ code: "provider" });

    const events = await store.readEvents(COURSE_ID);
    const latest = events.events.filter((event) => event.type === "glossary").at(-1);
    expect(latest?.id).toBe(first.event.id);
    expect(await glossaryEvents()).toHaveLength(1);
  });

  it("does not affect derived unit progress", async () => {
    await addExplanation("problem", "问题单元讲解");
    const course = await store.readCourse(COURSE_ID);
    if (!course) throw new Error("test course missing");
    const beforeEvents = await store.readEvents(COURSE_ID);
    const before = deriveCourseProgress(course, beforeEvents.events);

    const service = makeService(makeAI());
    await service.glossary(COURSE_ID);

    const afterEvents = await store.readEvents(COURSE_ID);
    const after = deriveCourseProgress(course, afterEvents.events);
    expect(after).toEqual(before);
  });

  it("does not lock the outline by itself and refreshes after an outline edit", async () => {
    const ai = makeAI();
    const service = makeService(ai);
    const first = await service.glossary(COURSE_ID);

    const courseService = createCourseService({
      store,
      tutorAI: makeAI(),
      generationLock: lock,
      now: () => NOW,
      newId: () => randomUUID(),
    });
    const course = await store.readCourse(COURSE_ID);
    if (!course) throw new Error("test course missing");
    const sections = course.outline.sections.map((section, index) =>
      index === 0
        ? { ...section, title: "更新后的问题单元标题" }
        : section,
    );
    const updated = await courseService.updateOutline(COURSE_ID, { sections });
    expect(updated?.outline.sections[0]?.title).toBe("更新后的问题单元标题");

    const second = await service.glossary(COURSE_ID);
    expect(second.created).toBe(true);
    expect(second.event.id).not.toBe(first.event.id);
    expect(ai.glossaryCalls).toHaveLength(2);
  });

});
