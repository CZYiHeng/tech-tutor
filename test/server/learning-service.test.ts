import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ModelError, type TutorAI } from "../../src/server/ai/index.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import {
  createLearningService,
  type LearningService,
} from "../../src/server/services/learning-service.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import type { UnitKind } from "../../src/shared/index.js";
import {
  makeChatEvent,
  makeCourse,
  makeExplanationEvent,
} from "./fixtures.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";

const COURSE_ID = "course-explain-0001";
const EVENT_ID = "event-explain-0001";
const NOW = new Date("2026-12-15T00:00:00.000Z");
const EXPLAIN_META = {
  model: "fake-model",
  promptId: "explain",
  promptVersion: "1",
};
const CHAT_META = { model: "fake-model", promptId: "chat", promptVersion: "1" };

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-learning-"));
  store = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  await store.createCourse(makeCourse(COURSE_ID));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeAI(chunks: string[]): FakeTutorAI {
  return new FakeTutorAI(undefined, async () => ({
    meta: EXPLAIN_META,
    chunks: (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
  }));
}

function makeService(tutorAI: TutorAI): LearningService {
  return createLearningService({
    store,
    tutorAI,
    generationLock: lock,
    now: () => NOW,
    newId: () => EVENT_ID,
  });
}

function chunksOf(chunks: readonly string[]): AsyncIterable<string> {
  return (async function* () {
    for (const chunk of chunks) yield chunk;
  })();
}

function makeChatAI(chunks: readonly string[]): FakeTutorAI {
  return new FakeTutorAI(undefined, undefined, async () => ({
    meta: CHAT_META,
    chunks: chunksOf(chunks),
  }));
}

function makeChatService(tutorAI: TutorAI): LearningService {
  return createLearningService({
    store,
    tutorAI,
    generationLock: lock,
    now: () => NOW,
  });
}

function explanationWithContent(
  unit: UnitKind,
  content: string,
): ReturnType<typeof makeExplanationEvent> {
  return { ...makeExplanationEvent(unit), data: { content } };
}

function chatWithContent(
  unit: UnitKind,
  user: string,
  assistant: string,
): ReturnType<typeof makeChatEvent> {
  return {
    ...makeChatEvent(unit),
    data: { user: { content: user }, assistant: { content: assistant } },
  };
}

function expectLockReleased(courseId: string): void {
  const lease = lock.tryAcquire(courseId);
  expect(lease).not.toBeNull();
  lease?.release();
}

describe("LearningService.explain", () => {
  it("streams deltas, persists the explanation, and returns safe HTML", async () => {
    const ai = makeAI(["## 问题", "\n\n旧办法不够。"]);
    const service = makeService(ai);
    const order: string[] = [];
    const deltas: string[] = [];

    const result = await service.explain(COURSE_ID, "problem", {
      onStart: () => order.push("start"),
      onDelta: (text) => {
        order.push("delta");
        deltas.push(text);
      },
    });

    expect(order).toEqual(["start", "delta", "delta"]);
    expect(deltas.join("")).toBe("## 问题\n\n旧办法不够。");
    expect(result.event).toEqual({
      id: EVENT_ID,
      at: NOW.toISOString(),
      unitId: "problem",
      type: "explanation",
      data: { content: "## 问题\n\n旧办法不够。" },
      meta: EXPLAIN_META,
    });
    expect(result.html).toContain("<h2>问题</h2>");
    expect(result.html).toContain("<p>旧办法不够。</p>");
    expect((await store.readEvents(COURSE_ID)).events).toEqual([result.event]);
    expect(ai.explainCalls[0]?.input).toEqual({
      technology: "Kafka",
      profile: makeCourse(COURSE_ID).profile,
      outline: makeCourse(COURSE_ID).outline,
      unit: "problem",
    });
    expectLockReleased(COURSE_ID);
  });

  it("rejects a duplicate explanation without calling the AI", async () => {
    await store.appendEvent(COURSE_ID, makeExplanationEvent("problem"));
    const ai = makeAI(["不应调用"]);
    const service = makeService(ai);

    await expect(service.explain(COURSE_ID, "problem")).rejects.toMatchObject({
      name: "ServiceError",
      code: "explanation_exists",
    });
    expect(ai.explainCalls).toHaveLength(0);
    expectLockReleased(COURSE_ID);
  });

  it("rejects generation when the course lock is already held", async () => {
    const lease = lock.tryAcquire(COURSE_ID);
    const ai = makeAI(["不应调用"]);
    const service = makeService(ai);

    await expect(service.explain(COURSE_ID, "problem")).rejects.toMatchObject({
      name: "ServiceError",
      code: "generation_in_progress",
    });
    expect(ai.explainCalls).toHaveLength(0);
    lease?.release();
    expectLockReleased(COURSE_ID);
  });

  it("returns course_not_found for a missing course and releases the lock", async () => {
    const missingId = "course-missing-0001";
    const ai = makeAI(["不应调用"]);
    const service = makeService(ai);

    await expect(service.explain(missingId, "problem")).rejects.toMatchObject({
      name: "ServiceError",
      code: "course_not_found",
    });
    expect(ai.explainCalls).toHaveLength(0);
    expectLockReleased(missingId);
  });

  it("does not persist partial output when the upstream stream fails", async () => {
    const ai = new FakeTutorAI(undefined, async () => ({
      meta: EXPLAIN_META,
      chunks: (async function* () {
        yield "部分内容";
        throw new ModelError("provider", "上游失败");
      })(),
    }));
    const service = makeService(ai);

    await expect(service.explain(COURSE_ID, "problem")).rejects.toMatchObject({
      code: "provider",
    });
    expect((await store.readEvents(COURSE_ID)).events).toEqual([]);
    expectLockReleased(COURSE_ID);
  });

  it("rejects an empty generated explanation without persisting it", async () => {
    const ai = makeAI([]);
    const service = makeService(ai);

    await expect(service.explain(COURSE_ID, "problem")).rejects.toMatchObject({
      code: "invalid_response",
    });
    expect((await store.readEvents(COURSE_ID)).events).toEqual([]);
    expectLockReleased(COURSE_ID);
  });

  it("discards the explanation when the caller aborts mid-stream", async () => {
    const controller = new AbortController();
    const service = makeService(makeAI(["第一段", "第二段"]));

    await expect(
      service.explain(COURSE_ID, "problem", {
        signal: controller.signal,
        onDelta: () => controller.abort(),
      }),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(controller.signal.aborted).toBe(true);
    expect((await store.readEvents(COURSE_ID)).events).toEqual([]);
    expectLockReleased(COURSE_ID);
  });
});

describe("LearningService.chat", () => {
  it("streams and saves a chat exchange only after completion", async () => {
    await store.appendEvent(COURSE_ID, explanationWithContent("problem", "一段讲解"));
    const ai = makeChatAI(["回答", "内容"]);
    const service = makeChatService(ai);
    const order: string[] = [];
    const deltas: string[] = [];

    const result = await service.chat(
      COURSE_ID,
      { question: "为什么？" },
      {
        onStart: () => order.push("start"),
        onDelta: (text) => {
          order.push("delta");
          deltas.push(text);
        },
      },
    );

    expect(order).toEqual(["start", "delta", "delta"]);
    expect(deltas.join("")).toBe("回答内容");
    expect(result.event).toMatchObject({
      unitId: "problem",
      type: "chat",
      data: {
        user: { content: "为什么？" },
        assistant: { content: "回答内容" },
      },
      meta: CHAT_META,
    });
    expect(result.html).toContain("<p>回答内容</p>");
    expect((await store.readEvents(COURSE_ID)).events.map((event) => event.type)).toEqual([
      "explanation",
      "chat",
    ]);
    expect(ai.chatCalls[0]?.input).toMatchObject({
      unit: "problem",
      explanation: "一段讲解",
      history: [],
      question: "为什么？",
    });
    expectLockReleased(COURSE_ID);
  });

  it("requires an explanation for the current unit", async () => {
    const ai = makeChatAI(["不应调用"]);
    const service = makeChatService(ai);

    await expect(
      service.chat(COURSE_ID, { question: "为什么？" }),
    ).rejects.toMatchObject({
      name: "ServiceError",
      code: "explanation_required",
    });
    expect(ai.chatCalls).toHaveLength(0);
    expectLockReleased(COURSE_ID);
  });

  it("uses the current unit explanation and only that unit's chat history", async () => {
    await store.appendEvent(COURSE_ID, explanationWithContent("problem", "问题讲解"));
    await store.appendEvent(
      COURSE_ID,
      explanationWithContent("mechanism", "机制讲解"),
    );
    await store.appendEvent(
      COURSE_ID,
      chatWithContent("problem", "问题单元旧问题", "问题单元旧回答"),
    );
    await store.appendEvent(
      COURSE_ID,
      chatWithContent("mechanism", "机制单元旧问题", "机制单元旧回答"),
    );
    const ai = makeChatAI(["回答"]);
    const service = makeChatService(ai);

    await service.chat(COURSE_ID, { question: "问题一" });
    expect(ai.chatCalls[0]?.input).toMatchObject({
      unit: "problem",
      explanation: "问题讲解",
      history: [
        { user: "问题单元旧问题", assistant: "问题单元旧回答" },
      ],
    });

    const course = await store.readCourse(COURSE_ID);
    if (!course) throw new Error("course missing");
    await store.saveCourse({
      ...course,
      progress: { ...course.progress, currentUnitId: "mechanism" },
    });

    await service.chat(COURSE_ID, { question: "问题二" });
    expect(ai.chatCalls[1]?.input).toMatchObject({
      unit: "mechanism",
      explanation: "机制讲解",
      history: [
        { user: "机制单元旧问题", assistant: "机制单元旧回答" },
      ],
    });
  });

  it("uses the requested unit even when the course current unit differs", async () => {
    await store.appendEvent(
      COURSE_ID,
      explanationWithContent("problem", "问题讲解"),
    );
    await store.appendEvent(
      COURSE_ID,
      explanationWithContent("mechanism", "机制讲解"),
    );
    const course = await store.readCourse(COURSE_ID);
    if (!course) throw new Error("course missing");
    await store.saveCourse({
      ...course,
      progress: { ...course.progress, currentUnitId: "mechanism" },
    });
    const ai = makeChatAI(["回答"]);
    const service = makeChatService(ai);

    const result = await service.chat(COURSE_ID, {
      question: "问题一",
      unit: "problem",
    });

    expect(result.event.unitId).toBe("problem");
    expect(ai.chatCalls[0]?.input).toMatchObject({
      unit: "problem",
      explanation: "问题讲解",
      history: [],
    });
  });

  it("keeps the current explanation across consecutive follow-ups", async () => {
    await store.appendEvent(COURSE_ID, explanationWithContent("problem", "一段讲解"));
    const ai = makeChatAI(["固定回答"]);
    const service = makeChatService(ai);

    await service.chat(COURSE_ID, { question: "第一问" });
    await service.chat(COURSE_ID, { question: "第二问" });

    expect(ai.chatCalls[1]?.input).toMatchObject({
      explanation: "一段讲解",
      history: [{ user: "第一问", assistant: "固定回答" }],
      question: "第二问",
    });
  });

  it("does not persist a chat exchange when the upstream fails", async () => {
    await store.appendEvent(COURSE_ID, explanationWithContent("problem", "一段讲解"));
    const ai = new FakeTutorAI(undefined, undefined, async () => ({
      meta: CHAT_META,
      chunks: (async function* () {
        yield "部分回答";
        throw new ModelError("provider", "上游失败");
      })(),
    }));
    const service = makeChatService(ai);

    await expect(
      service.chat(COURSE_ID, { question: "为什么？" }),
    ).rejects.toMatchObject({ code: "provider" });
    expect((await store.readEvents(COURSE_ID)).events.map((event) => event.type)).toEqual([
      "explanation",
    ]);
    expectLockReleased(COURSE_ID);
  });

  it("discards a chat exchange when the caller aborts mid-stream", async () => {
    await store.appendEvent(COURSE_ID, explanationWithContent("problem", "一段讲解"));
    const controller = new AbortController();
    const service = makeChatService(makeChatAI(["第一段", "第二段"]));

    await expect(
      service.chat(
        COURSE_ID,
        { question: "为什么？" },
        {
          signal: controller.signal,
          onDelta: () => controller.abort(),
        },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    expect((await store.readEvents(COURSE_ID)).events.map((event) => event.type)).toEqual([
      "explanation",
    ]);
    expectLockReleased(COURSE_ID);
  });

  it("rejects chat when the course generation lock is held", async () => {
    await store.appendEvent(COURSE_ID, explanationWithContent("problem", "一段讲解"));
    const lease = lock.tryAcquire(COURSE_ID);
    const ai = makeChatAI(["不应调用"]);
    const service = makeChatService(ai);

    await expect(
      service.chat(COURSE_ID, { question: "为什么？" }),
    ).rejects.toMatchObject({ code: "generation_in_progress" });
    expect(ai.chatCalls).toHaveLength(0);
    lease?.release();
    expectLockReleased(COURSE_ID);
  });
});
