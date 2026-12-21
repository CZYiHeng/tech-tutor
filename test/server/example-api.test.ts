import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ExampleInput,
  ExampleResult,
} from "../../src/server/ai/index.js";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createCourseService } from "../../src/server/services/course-service.js";
import { createExampleService } from "../../src/server/services/example-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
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
import { makeTestModelSettings } from "./test-model-settings.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const COURSE_ID = "course-example-api-0001";
const TASK_ID = "task-example-api-0001";
const EXAMPLE_CONTENT =
  "## 完整示例\n\n示例正文。\n\n## 推理过程\n\n推理说明。\n\n## 常见错误\n\n常见错误。\n\n## 对照评分标准\n\n对照说明。";
const EXAMPLE_META = {
  model: "fake-model",
  promptId: "example",
  promptVersion: "1",
};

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

let dataDir: string;
let store: CourseStore;
let lock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-example-api-"));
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
          yield "## 完整示例";
          yield "\n\n示例正文。";
        })(),
      })),
  );
}

function makeApp(tutorAI: FakeTutorAI): ReturnType<typeof createApp> {
  const courseService = createCourseService({
    store,
    tutorAI,
    generationLock: lock,
  });
  const exampleService = createExampleService({
    store,
    tutorAI,
    generationLock: lock,
    now: () => new Date("2026-12-15T00:00:00.000Z"),
  });
  return createApp({
    modelSettings: makeTestModelSettings(loadConfig({})),
    courseService,
    learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService,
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

function examplePath(courseId = COURSE_ID, unit = "problem"): string {
  return `/api/courses/${courseId}/units/${unit}/example`;
}

describe("example SSE API", () => {
  it("streams deltas and a done event without exposing hidden reference points", async () => {
    const ai = makeAI();
    const app = makeApp(ai);

    const response = await request(app).post(examplePath()).send({});

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    const events = parseSse(response.text);
    expect(events.map((event) => event.event)).toEqual([
      "delta",
      "delta",
      "done",
    ]);
    const done = events[2]?.data as {
      event: { type: string; data: { taskId: string } };
      html: string;
    };
    expect(done.event.type).toBe("example");
    expect(done.event.data.taskId).toBe(TASK_ID);
    expect(done.html).toContain("<h2>完整示例</h2>");
    expect(response.text).not.toContain("referencePoints");
    expect(response.text).not.toContain("方案应明确服务对象与不做的范围");
    expect(ai.exampleCalls).toHaveLength(1);
    expect(ai.exampleCalls[0]?.input.task).toMatchObject({
      title: "设计一个可落地的方案",
      criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
    });
  });

  it("returns the existing example without calling the model again", async () => {
    const ai = makeAI();
    const app = makeApp(ai);

    const first = await request(app).post(examplePath()).send({});
    const second = await request(app).post(examplePath()).send({});
    const firstDone = parseSse(first.text).at(-1)?.data as {
      event: { id: string };
    };
    const secondDone = parseSse(second.text).at(-1)?.data as {
      event: { id: string };
    };

    expect(second.status).toBe(200);
    expect(secondDone.event.id).toBe(firstDone.event.id);
    expect(ai.exampleCalls).toHaveLength(1);
  });

  it("returns stable JSON errors before a stream starts", async () => {
    const noTaskCourse = "course-example-api-no-task-0001";
    await store.createCourse(makeCourse(noTaskCourse));
    await store.appendEvent(noTaskCourse, makeExplanationEvent("problem"));
    const noAttemptCourse = "course-example-api-no-attempt-0001";
    await store.createCourse(makeCourse(noAttemptCourse));
    await store.appendEvent(noAttemptCourse, makeExplanationEvent("problem"));
    await store.appendEvent(
      noAttemptCourse,
      makeTaskDefinitionEvent("problem", TASK_ID),
    );
    const ai = makeAI();
    const app = makeApp(ai);

    const noTask = await request(app).post(examplePath(noTaskCourse)).send({});
    expect(noTask.status).toBe(409);
    expect(noTask.body.error).toMatchObject({ code: "example_task_required" });

    const noAttempt = await request(app)
      .post(examplePath(noAttemptCourse))
      .send({});
    expect(noAttempt.status).toBe(409);
    expect(noAttempt.body.error).toMatchObject({
      code: "example_attempt_required",
    });
    expect(ai.exampleCalls).toHaveLength(0);
  });

  it("rejects invalid course ids and unit kinds", async () => {
    const app = makeApp(makeAI());

    const badId = await request(app)
      .post("/api/courses/bad/units/problem/example")
      .send({});
    expect(badId.status).toBe(400);

    const badKind = await request(app)
      .post(examplePath(COURSE_ID, "unknown"))
      .send({});
    expect(badKind.status).toBe(400);
  });
});
