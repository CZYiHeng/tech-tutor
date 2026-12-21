import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ModelError,
  createPromptRegistry,
  createTutorAI,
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
import { FakeModelRunner } from "./fake-model-runner.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const COURSE_ID = "course-explain-0001";
const EVENT_ID = "event-explain-0001";
const NOW = new Date("2026-12-15T00:00:00.000Z");
const EXPLAIN_META = {
  model: "fake-model",
  promptId: "explain",
  promptVersion: "1",
};

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-explain-api-"));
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

function makeApp(tutorAI: TutorAI): ReturnType<typeof createApp> {
  const learningService = createLearningService({
    store,
    tutorAI,
    generationLock: lock,
    now: () => NOW,
    newId: () => EVENT_ID,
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

function pathFor(courseId = COURSE_ID, unit = "problem"): string {
  return `/api/courses/${courseId}/units/${unit}/explanation`;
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
        if (line.startsWith("event:")) event = line.slice("event:".length).trim();
        else if (line.startsWith("data:")) {
          dataLines.push(line.slice("data:".length).trimStart());
        }
      }
      return { event, data: JSON.parse(dataLines.join("\n")) as unknown };
    });
}

async function waitFor(
  predicate: () => boolean,
  label: string,
): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

describe("explanation SSE API", () => {
  it("streams delta events and a persisted done event", async () => {
    const app = makeApp(makeAI(["## 问题背景", "\n\n旧办法不够。"]));

    const response = await request(app).post(pathFor()).send({});

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual([
      "delta",
      "delta",
      "done",
    ]);

    const deltas = events
      .filter((event) => event.event === "delta")
      .map((event) => streamEventSchemas.delta.parse(event.data).text);
    expect(deltas.join("")).toBe("## 问题背景\n\n旧办法不够。");

    const done = streamEventSchemas.done.parse(
      events.find((event) => event.event === "done")?.data,
    );
    expect(done.event).toMatchObject({
      id: EVENT_ID,
      at: NOW.toISOString(),
      unitId: "problem",
      type: "explanation",
      data: { content: "## 问题背景\n\n旧办法不够。" },
      meta: EXPLAIN_META,
    });
    expect(done.html).toContain("<h2>问题背景</h2>");
    expect((await store.readEvents(COURSE_ID)).events).toEqual([done.event]);

    const lease = lock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();
    lease?.release();
  });

  it("streams through the real prompt and a fake model runner", async () => {
    const prompts = await createPromptRegistry();
    const modelRunner = new FakeModelRunner({
      stream: async function* () {
        yield "## 模型讲解";
        yield "\n\n内容来自假模型。";
      },
    });
    const ai = createTutorAI({ modelRunner, prompts });
    const app = makeApp(ai);

    const response = await request(app).post(pathFor()).send({});

    expect(response.status).toBe(200);
    const events = parseSse(response.text);
    const done = streamEventSchemas.done.parse(
      events.find((event) => event.event === "done")?.data,
    );
    expect(done.event).toMatchObject({
      type: "explanation",
      data: { content: "## 模型讲解\n\n内容来自假模型。" },
      meta: { model: "fake-model", promptId: "explain", promptVersion: "1" },
    });
    expect(modelRunner.streamCalls).toHaveLength(1);
    expect(modelRunner.streamCalls[0]?.messages[1]?.content).toContain("Kafka");
    expect(done.html).toContain("<h2>模型讲解</h2>");

    const detailResponse = await request(app).get(`/api/courses/${COURSE_ID}`);
    expect(detailResponse.status).toBe(200);
    const detail = courseDetailResponseSchema.parse(detailResponse.body);
    expect(detail.rendered[done.event.id]).toBe(done.html);
  });

  it("rejects a duplicate explanation as JSON 409 before starting SSE", async () => {
    await store.appendEvent(COURSE_ID, makeExplanationEvent("problem"));
    const ai = makeAI(["不应调用"]);
    const app = makeApp(ai);

    const response = await request(app).post(pathFor()).send({});

    expect(response.status).toBe(409);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body.error).toMatchObject({ code: "explanation_exists" });
    expect(ai.explainCalls).toHaveLength(0);
  });

  it("returns 503 JSON when no model is configured", async () => {
    const app = makeApp(createUnavailableTutorAI());

    const response = await request(app).post(pathFor()).send({});

    expect(response.status).toBe(503);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body.error).toMatchObject({ code: "model_not_configured" });
    expect((await store.readEvents(COURSE_ID)).events).toEqual([]);
  });

  it("returns JSON 404 and 400 before starting SSE for missing resources", async () => {
    const app = makeApp(makeAI(["不应调用"]));

    const missingCourse = await request(app)
      .post(pathFor("course-missing-0001"))
      .send({});
    expect(missingCourse.status).toBe(404);
    expect(missingCourse.headers["content-type"]).toContain("application/json");
    expect(missingCourse.body.error).toMatchObject({ code: "course_not_found" });

    const badKind = await request(app)
      .post(pathFor(COURSE_ID, "not-a-kind"))
      .send({});
    expect(badKind.status).toBe(400);
    expect(badKind.headers["content-type"]).toContain("application/json");
    expect(badKind.body.error).toMatchObject({ code: "bad_request" });
  });

  it("streams an error event and saves nothing when the upstream fails", async () => {
    const ai = new FakeTutorAI(undefined, async () => ({
      meta: EXPLAIN_META,
      chunks: (async function* () {
        yield "部分内容";
        throw new ModelError("provider", "上游失败");
      })(),
    }));
    const app = makeApp(ai);

    const response = await request(app).post(pathFor()).send({});

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual(["delta", "error"]);
    const error = streamEventSchemas.error.parse(
      events.find((event) => event.event === "error")?.data,
    );
    expect(error).toMatchObject({ code: "model_provider" });
    expect(events.some((event) => event.event === "done")).toBe(false);
    expect((await store.readEvents(COURSE_ID)).events).toEqual([]);

    const lease = lock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();
    lease?.release();
  });

  it("streams an error event for an empty model response", async () => {
    const app = makeApp(makeAI([]));

    const response = await request(app).post(pathFor()).send({});

    expect(response.status).toBe(200);
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual(["error"]);
    expect(
      streamEventSchemas.error.parse(
        events.find((event) => event.event === "error")?.data,
      ),
    ).toMatchObject({ code: "model_invalid_response" });
    expect((await store.readEvents(COURSE_ID)).events).toEqual([]);
  });

  it("returns 409 to a second concurrent request without saving a duplicate", async () => {
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const ai = new FakeTutorAI(undefined, async () => {
      markStarted();
      return {
        meta: EXPLAIN_META,
        chunks: (async function* () {
          yield "第一段";
          await gate;
          yield "第二段";
        })(),
      };
    });
    const app = makeApp(ai);

    const firstPromise = new Promise<{
      status: number;
      headers: Record<string, string | undefined>;
      text: string;
    }>((resolve, reject) => {
      request(app)
        .post(pathFor())
        .send({})
        .end((error, response) => {
          if (error) reject(error);
          else
            resolve({
              status: response.status,
              headers: response.headers,
              text: response.text,
            });
        });
    });

    await started;
    const second = await request(app).post(pathFor()).send({});
    expect(second.status).toBe(409);
    expect(second.body.error).toMatchObject({ code: "generation_in_progress" });
    const deleteDuringGeneration = await request(app).delete(
      `/api/courses/${COURSE_ID}`,
    );
    expect(deleteDuringGeneration.status).toBe(409);
    expect(deleteDuringGeneration.body.error).toMatchObject({
      code: "generation_in_progress",
    });

    releaseGate();
    const first = await firstPromise;
    expect(first.status).toBe(200);
    expect(parseSse(first.text).some((event) => event.event === "done")).toBe(true);
    expect((await store.readEvents(COURSE_ID)).events).toHaveLength(1);
  });

  it("aborts the upstream when the client disconnects and saves nothing", async () => {
    const ai = new FakeTutorAI(undefined, async (_input, options) => {
      const signal = options?.signal;
      if (!signal) throw new Error("expected a request abort signal");
      return {
        meta: EXPLAIN_META,
        chunks: (async function* () {
          yield "第一段";
          await new Promise<void>((resolve) => {
            if (signal.aborted) {
              resolve();
              return;
            }
            signal.addEventListener("abort", () => resolve(), { once: true });
          });
          throw new ModelError("aborted", "模型请求已取消。");
        })(),
      };
    });
    const app = makeApp(ai);
    const server = app.listen(0, "127.0.0.1");

    try {
      await once(server, "listening");
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      await new Promise<void>((resolve) => {
        const request = http.request(
          {
            host: "127.0.0.1",
            port,
            path: pathFor(),
            method: "POST",
            headers: { "Content-Type": "application/json" },
          },
          (response) => {
            response.once("data", () => {
              request.destroy();
              resolve();
            });
            response.on("end", resolve);
          },
        );
        request.on("error", () => resolve());
        request.end("{}");
      });

      await waitFor(() => {
        const lease = lock.tryAcquire(COURSE_ID);
        if (!lease) return false;
        lease.release();
        return true;
      }, "generation lock release");

      expect(ai.explainCalls[0]?.signal?.aborted).toBe(true);
      expect((await store.readEvents(COURSE_ID)).events).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
