import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  OutlineGenerationError,
  createPromptRegistry,
  createTutorAI,
  createUnavailableTutorAI,
} from "../../src/server/ai/index.js";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createCourseService } from "../../src/server/services/course-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import type { LearningService } from "../../src/server/services/learning-service.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import {
  courseDetailResponseSchema,
  courseListResponseSchema,
  courseResponseSchema,
  type Course,
} from "../../src/shared/index.js";
import {
  makeCheckDefinitionEvent,
  makeCourse,
  makeExplanationEvent,
} from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import { FakeTutorAI, makeOutlineResult } from "./fake-tutor-ai.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedTaskService } from "./unused-task-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedJobPlanService } from "./unused-job-plan-service.js";

const createInput = {
  technology: "Kafka",
  profile: { level: "beginner" as const },
};

let dataDir: string;
let store: CourseStore;
let tutorAI: FakeTutorAI;
let app: ReturnType<typeof createApp>;
let generationLock: InMemoryGenerationLock;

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
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-api-"));
  store = createFileCourseStore(dataDir);
  tutorAI = new FakeTutorAI();
  generationLock = new InMemoryGenerationLock();
  app = createApp({
    modelSettings: makeTestModelSettings(loadConfig({})),
    courseService: createCourseService({ store, tutorAI, generationLock }),
    learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
  });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

async function createCourse(input: unknown = createInput): Promise<Course> {
  const response = await request(app).post("/api/courses").send(input);
  expect(response.status).toBe(201);
  return courseResponseSchema.parse(response.body).course;
}

describe("course API", () => {
  it("creates a course, lists it, and reads it back", async () => {
    const response = await request(app).post("/api/courses").send(createInput);

    expect(response.status).toBe(201);
    const course = courseResponseSchema.parse(response.body).course;
    expect(course.technology).toBe("Kafka");
    expect(course.profile.goal).toBe("");
    expect(course.outlineMeta.promptId).toBe("outline");
    expect(course.progress).toEqual({ currentUnitId: "problem", completedUnits: [] });
    expect(tutorAI.outlineCalls[0]?.input.profile.goal).toBe("");

    const listResponse = await request(app).get("/api/courses");
    expect(listResponse.status).toBe(200);
    expect(courseListResponseSchema.parse(listResponse.body)).toMatchObject({
      courses: [{ id: course.id }],
      warnings: [],
    });

    const getResponse = await request(app).get(`/api/courses/${course.id}`);
    expect(getResponse.status).toBe(200);
    const detail = courseDetailResponseSchema.parse(getResponse.body);
    expect(detail.course).toEqual(course);
    expect(detail.activities).toEqual([]);
    expect(detail.warnings).toEqual([]);
  });

  it("returns client-safe activities without hidden self-check reference points", async () => {
    const course = await createCourse();
    const checkDefinition = makeCheckDefinitionEvent("problem");
    if (checkDefinition.type !== "check.definition") {
      throw new Error("unexpected event type");
    }
    await store.appendEvent(course.id, checkDefinition);

    const response = await request(app).get(`/api/courses/${course.id}`);

    expect(response.status).toBe(200);
    const detail = courseDetailResponseSchema.parse(response.body);
    expect(detail.activities).toHaveLength(1);
    expect(detail.activities[0]).toMatchObject({ type: "check.definition" });
    expect(response.text).not.toContain("referencePoints");
    for (const point of checkDefinition.data.referencePoints) {
      expect(response.text).not.toContain(point);
    }
  });

  it("creates a course end to end with a fake model runner and the real prompt", async () => {
    const prompts = await createPromptRegistry();
    const glossary = {
      terms: [
        {
          term: "std::mutex",
          definition: "互斥量，用来保护临界区。",
          role: "让同一时刻只有一个线程进入被保护的代码。",
          problem: "避免多个线程无同步地修改同一份共享数据。",
        },
      ],
    };
    const modelRunner = new FakeModelRunner({
      generate: async (messages) => {
        const isGlossary = messages.some((message) =>
          message.content.includes("课程关键词编辑"),
        );
        return JSON.stringify(
          isGlossary ? glossary : makeOutlineResult().outline,
        );
      },
    });
    const realAI = createTutorAI({ modelRunner, prompts });
    const endToEndApp = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: createCourseService({
        store,
        tutorAI: realAI,
        generationLock,
      }),
      learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
    });

    const response = await request(endToEndApp)
      .post("/api/courses")
      .send(createInput);

    expect(response.status).toBe(201);
    const course = courseResponseSchema.parse(response.body).course;
    expect(course.outlineMeta).toEqual({
      model: "fake-model",
      promptId: "outline",
      promptVersion: "1",
    });
    expect(modelRunner.generateCalls).toHaveLength(2);
    expect((await store.listCourses()).courses).toHaveLength(1);
    const detailResponse = await request(endToEndApp).get(
      `/api/courses/${course.id}`,
    );
    expect(
      courseDetailResponseSchema.parse(detailResponse.body).activities,
    ).toEqual([expect.objectContaining({ type: "glossary" })]);
  });

  it("rejects invalid create input without calling the AI", async () => {
    const response = await request(app).post("/api/courses").send({
      technology: "",
      profile: { level: "beginner" },
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("bad_request");
    expect(response.body.error.message).toContain("technology");
    expect(tutorAI.outlineCalls).toHaveLength(0);
    expect((await request(app).get("/api/courses")).body.courses).toEqual([]);
  });

  it("returns 503 when no model is configured and does not persist a course", async () => {
    const unavailableApp = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: createCourseService({
        store,
        tutorAI: createUnavailableTutorAI(),
        generationLock,
      }),
      learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
    });

    const response = await request(unavailableApp)
      .post("/api/courses")
      .send(createInput);

    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({ code: "model_not_configured" });
    expect((await store.listCourses()).courses).toEqual([]);
  });

  it("returns 502 when the outline remains invalid after repair", async () => {
    const invalidOutlineApp = createApp({
      modelSettings: makeTestModelSettings(loadConfig({})),
      courseService: createCourseService({
        store,
        generationLock,
        tutorAI: new FakeTutorAI(async () => {
          throw new OutlineGenerationError(["sections: 不合法"]);
        }),
      }),
      learningService: unusedLearningService,
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService: unusedJobPlanService,
    promptSettings: unusedPromptSettingsService,
    });

    const response = await request(invalidOutlineApp)
      .post("/api/courses")
      .send(createInput);

    expect(response.status).toBe(502);
    expect(response.body.error).toMatchObject({ code: "outline_invalid" });
    expect((await store.listCourses()).courses).toEqual([]);
  });

  it("updates outline titles only before learning content exists", async () => {
    const course = await createCourse();
    const editedSections = course.outline.sections.map((section, index) =>
      index === 0 ? { ...section, title: "新的问题单元标题" } : section,
    );

    const updateResponse = await request(app)
      .patch(`/api/courses/${course.id}/outline`)
      .send({ sections: editedSections });

    expect(updateResponse.status).toBe(200);
    const updated = courseResponseSchema.parse(updateResponse.body).course;
    expect(updated.outline.sections[0]?.title).toBe("新的问题单元标题");

    await store.appendEvent(course.id, makeExplanationEvent("problem"));
    const lockedResponse = await request(app)
      .patch(`/api/courses/${course.id}/outline`)
      .send({ sections: course.outline.sections });

    expect(lockedResponse.status).toBe(409);
    expect(lockedResponse.body.error).toMatchObject({ code: "outline_locked" });
    const current = await store.readCourse(course.id);
    expect(current?.outline.sections[0]?.title).toBe("新的问题单元标题");
  });

  it("deletes a course and returns 404 for unknown resources", async () => {
    const missing = "course-missing-0001";
    expect((await request(app).get(`/api/courses/${missing}`)).status).toBe(404);
    expect(
      (await request(app).patch(`/api/courses/${missing}/outline`).send({
        sections: makeCourse().outline.sections,
      })).status,
    ).toBe(404);
    expect((await request(app).delete(`/api/courses/${missing}`)).status).toBe(404);

    const course = await createCourse();
    const deleteResponse = await request(app).delete(`/api/courses/${course.id}`);
    expect(deleteResponse.status).toBe(204);
    expect(deleteResponse.text).toBe("");
    expect((await request(app).get(`/api/courses/${course.id}`)).status).toBe(404);
    expect((await store.listCourses()).courses).toEqual([]);
  });

  it("rejects malformed course IDs", async () => {
    const response = await request(app).get("/api/courses/bad-id");
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("bad_request");
  });

  it("lists surviving courses and exposes corrupt-course warnings", async () => {
    const first = await createCourse();
    const second = await createCourse({
      technology: "Redis",
      profile: { level: "basics", goal: "" },
    });
    await writeFile(
      path.join(dataDir, "courses", first.id, "course.json"),
      "{broken",
      "utf8",
    );

    const response = await request(app).get("/api/courses");
    expect(response.status).toBe(200);
    const list = courseListResponseSchema.parse(response.body);
    expect(list.courses.map((course) => course.id)).toEqual([second.id]);
    expect(list.warnings).toHaveLength(1);
    expect(list.warnings[0]).toMatchObject({ code: "corrupt_course" });
  });

  it("rejects a PATCH body that is not a valid outline edit", async () => {
    const course = await createCourse();
    const response = await request(app)
      .patch(`/api/courses/${course.id}/outline`)
      .send({ sections: [] });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("bad_request");
  });
});
