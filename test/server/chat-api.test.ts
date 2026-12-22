import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ModelError,
  createUnavailableTutorAI,
  type TutorAI,
} from "../../src/server/ai/index.js";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createCourseService } from "../../src/server/services/course-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import { createLearningService } from "../../src/server/services/learning-service.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import {
  courseDetailResponseSchema,
  streamEventSchemas,
} from "../../src/shared/index.js";
import { makeCourse, makeExplanationEvent } from "./fixtures.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const COURSE_ID = "course-chat-0001";
const NOW = new Date("2026-12-15T00:00:00.000Z");
const EXPLANATION_TEXT = "## 当前讲解\n\n讲解正文。";
const CHAT_META = {
  model: "fake-model",
  promptId: "chat",
  promptVersion: "1",
};

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-chat-api-"));
  store = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  await store.createCourse(makeCourse(COURSE_ID));
  await store.appendEvent(COURSE_ID, {
    ...makeExplanationEvent("problem"),
    data: { content: EXPLANATION_TEXT },
  });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeChatAI(chunks: string[]): FakeTutorAI {
  return new FakeTutorAI(undefined, undefined, async () => ({
    meta: CHAT_META,
    chunks: (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
  }));
}

function makeApp(tutorAI: TutorAI): ReturnType<typeof createApp> {
  const learningService = createLearningService({
    store,
    tutorAI,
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
    learningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
  });
}

function chatPath(courseId = COURSE_ID): string {
  return `/api/courses/${courseId}/chat`;
}

function parseSse(text: string): Array<{ event: string; data: unknown }> {
  return text
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      let event = "";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice("event:".length).trim();
        else if (line.startsWith("data:")) {
          dataLines.push(line.slice("data:".length).trimStart());
        }
      }
      return { event, data: JSON.parse(dataLines.join("\n")) as unknown };
    });
}

describe("chat SSE API", () => {
  it("streams a chat exchange, saves it, and exposes it through course detail", async () => {
    const ai = makeChatAI(["回答", "内容"]);
    const app = makeApp(ai);

    const response = await request(app)
      .post(chatPath())
      .send({ question: "为什么需要异步？" });

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual(["delta", "delta", "done"]);

    const done = streamEventSchemas.done.parse(
      events.find((event) => event.event === "done")?.data,
    );
    expect(done.event).toMatchObject({
      unitId: "problem",
      type: "chat",
      data: {
        user: { content: "为什么需要异步？" },
        assistant: { content: "回答内容" },
      },
      meta: CHAT_META,
    });
    expect(done.html).toContain("<p>回答内容</p>");
    expect(ai.chatCalls[0]?.input).toMatchObject({
      unit: "problem",
      explanation: EXPLANATION_TEXT,
      history: [],
      question: "为什么需要异步？",
    });

    const stored = await store.readEvents(COURSE_ID);
    expect(stored.events.map((event) => event.type)).toEqual(["explanation", "chat"]);

    const detailResponse = await request(app).get(`/api/courses/${COURSE_ID}`);
    expect(detailResponse.status).toBe(200);
    const detail = courseDetailResponseSchema.parse(detailResponse.body);
    expect(detail.activities.map((event) => event.type)).toEqual([
      "explanation",
      "chat",
    ]);
    expect(detail.activities[1]).toEqual(done.event);
    expect(detail.rendered[done.event.id]).toBe(done.html);
    expect(detail.warnings).toEqual([]);
  });

  it("uses the requested unit instead of the course's current unit", async () => {
    const mechanismExplanation = makeExplanationEvent("mechanism");
    if (mechanismExplanation.type !== "explanation") {
      throw new Error("unexpected event type");
    }
    await store.appendEvent(COURSE_ID, {
      ...mechanismExplanation,
      data: { content: "## 机制讲解\n\n机制正文。" },
    });
    const course = await store.readCourse(COURSE_ID);
    if (!course) throw new Error("course missing");
    await store.saveCourse({
      ...course,
      progress: { ...course.progress, currentUnitId: "mechanism" },
    });
    const ai = makeChatAI(["问题回答"]);
    const app = makeApp(ai);

    const response = await request(app)
      .post(chatPath())
      .send({ question: "为什么？", unit: "problem" });

    expect(response.status).toBe(200);
    const events = parseSse(response.text);
    const done = streamEventSchemas.done.parse(
      events.find((event) => event.event === "done")?.data,
    );
    expect(done.event.unitId).toBe("problem");
    expect(ai.chatCalls[0]?.input).toMatchObject({
      unit: "problem",
      explanation: EXPLANATION_TEXT,
      question: "为什么？",
    });
    const stored = await store.readEvents(COURSE_ID);
    const chatEvent = stored.events.find((event) => event.type === "chat");
    expect(chatEvent?.unitId).toBe("problem");
    const savedCourse = await store.readCourse(COURSE_ID);
    expect(savedCourse?.progress.currentUnitId).toBe("mechanism");
  });

  it("requires an explanation for the current unit", async () => {
    const course = await store.readCourse(COURSE_ID);
    if (!course) throw new Error("course missing");
    await store.saveCourse({
      ...course,
      progress: { ...course.progress, currentUnitId: "mechanism" },
    });
    const ai = makeChatAI(["不应调用"]);
    const app = makeApp(ai);

    const response = await request(app)
      .post(chatPath())
      .send({ question: "为什么？" });

    expect(response.status).toBe(409);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body.error).toMatchObject({ code: "explanation_required" });
    expect(ai.chatCalls).toHaveLength(0);
  });

  it("validates the question and course before starting SSE", async () => {
    const ai = makeChatAI(["不应调用"]);
    const app = makeApp(ai);

    const badQuestion = await request(app)
      .post(chatPath())
      .send({ question: "   " });
    expect(badQuestion.status).toBe(400);
    expect(badQuestion.headers["content-type"]).toContain("application/json");
    expect(badQuestion.body.error).toMatchObject({ code: "bad_request" });

    const badUnit = await request(app)
      .post(chatPath())
      .send({ question: "为什么？", unit: "unknown" });
    expect(badUnit.status).toBe(400);
    expect(badUnit.body.error).toMatchObject({ code: "bad_request" });

    const missingCourse = await request(app)
      .post(chatPath("course-missing-0001"))
      .send({ question: "为什么？" });
    expect(missingCourse.status).toBe(404);
    expect(missingCourse.headers["content-type"]).toContain("application/json");
    expect(missingCourse.body.error).toMatchObject({ code: "course_not_found" });
    expect(ai.chatCalls).toHaveLength(0);
  });

  it("returns 503 JSON when no model is configured", async () => {
    const app = makeApp(createUnavailableTutorAI());

    const response = await request(app)
      .post(chatPath())
      .send({ question: "为什么？" });

    expect(response.status).toBe(503);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body.error).toMatchObject({ code: "model_not_configured" });
    expect((await store.readEvents(COURSE_ID)).events.map((event) => event.type)).toEqual([
      "explanation",
    ]);
  });

  it("streams an error event and saves nothing when the upstream fails", async () => {
    const ai = new FakeTutorAI(undefined, undefined, async () => ({
      meta: CHAT_META,
      chunks: (async function* () {
        yield "部分回答";
        throw new ModelError("provider", "上游失败");
      })(),
    }));
    const app = makeApp(ai);

    const response = await request(app)
      .post(chatPath())
      .send({ question: "为什么？" });

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual(["delta", "error"]);
    expect(
      streamEventSchemas.error.parse(
        events.find((event) => event.event === "error")?.data,
      ),
    ).toMatchObject({ code: "model_provider" });
    expect((await store.readEvents(COURSE_ID)).events.map((event) => event.type)).toEqual([
      "explanation",
    ]);
  });

  it("streams an error event for an empty model response", async () => {
    const app = makeApp(makeChatAI([]));

    const response = await request(app)
      .post(chatPath())
      .send({ question: "为什么？" });

    expect(response.status).toBe(200);
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual(["error"]);
    expect(
      streamEventSchemas.error.parse(
        events.find((event) => event.event === "error")?.data,
      ),
    ).toMatchObject({ code: "model_invalid_response" });
    expect((await store.readEvents(COURSE_ID)).events.map((event) => event.type)).toEqual([
      "explanation",
    ]);
  });
});
