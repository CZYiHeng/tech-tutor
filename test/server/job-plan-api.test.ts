import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { ModelError } from "../../src/server/ai/index.js";
import { createCourseService } from "../../src/server/services/course-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import { createJobPlanService } from "../../src/server/services/job-plan-service.js";
import {
  createFileCourseStore,
  createFileJobPlanStore,
} from "../../src/server/store/index.js";
import { MODEL_NOT_CONFIGURED_MESSAGE } from "../../src/shared/index.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";
import { JOB_DESCRIPTION_SAMPLE, makeJobAnalysisDraft } from "./fixtures.js";
import { makeTestModelSettings } from "./test-model-settings.js";
import { unusedCheckService } from "./unused-check-service.js";
import { unusedExampleService } from "./unused-example-service.js";
import { unusedPromptSettingsService } from "./unused-prompt-settings-service.js";
import { unusedTaskService } from "./unused-task-service.js";

const JOB_ANALYSIS_META = {
  model: "fake-model",
  promptId: "job.analyze",
  promptVersion: "1",
};

let dataDir: string;
let lock: InMemoryGenerationLock;

function makeTutorAI(
  handler: () => Promise<{
    readonly draft: ReturnType<typeof makeJobAnalysisDraft>;
    readonly meta: typeof JOB_ANALYSIS_META;
  }> = async () => ({
    draft: makeJobAnalysisDraft(),
    meta: JOB_ANALYSIS_META,
  }),
): FakeTutorAI {
  return new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async () => handler(),
  );
}

function makeApp(tutorAI: FakeTutorAI) {
  const courseStore = createFileCourseStore(dataDir);
  const jobPlanStore = createFileJobPlanStore(dataDir);
  const courseService = createCourseService({
    store: courseStore,
    tutorAI,
    generationLock: lock,
  });
  const jobPlanService = createJobPlanService({
    store: jobPlanStore,
    tutorAI,
    courseService,
    generationLock: lock,
    now: () => new Date("2026-12-20T00:00:00.000Z"),
  });
  return createApp({
    modelSettings: makeTestModelSettings(loadConfig({})),
    courseService,
    learningService: {
      explain: async () => {
        throw new Error("learning service should not be called");
      },
      chat: async () => {
        throw new Error("learning service should not be called");
      },
      focusLesson: async () => {
        throw new Error("learning service should not be called");
      },
      glossary: async () => {
        throw new Error("learning service should not be called");
      },
    },
    checkService: unusedCheckService,
    taskService: unusedTaskService,
    exampleService: unusedExampleService,
    jobPlanService,
    promptSettings: unusedPromptSettingsService,
  });
}

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-job-plan-api-"));
  lock = new InMemoryGenerationLock();
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("job plan API", () => {
  it("creates, lists, reads and deletes a job plan", async () => {
    const app = makeApp(makeTutorAI());
    const created = await request(app)
      .post("/api/job-plans")
      .send({
        jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
        level: "basics",
      })
      .expect(201);

    const plan = created.body.plan as {
      id: string;
      jobDescriptions: string[];
      analysis: { problems: Array<{ id: string }> };
    };
    expect(plan.jobDescriptions).toEqual([JOB_DESCRIPTION_SAMPLE]);
    expect(plan.analysis.problems).toHaveLength(2);

    const listed = await request(app).get("/api/job-plans").expect(200);
    expect(listed.body.warnings).toEqual([]);
    expect(listed.body.plans).toHaveLength(1);
    expect(listed.body.plans[0]).not.toHaveProperty("jobDescriptions");
    expect(listed.body.plans[0]).toMatchObject({
      id: plan.id,
      problemCount: 2,
      linkedCourseCount: 0,
    });

    const detail = await request(app)
      .get(`/api/job-plans/${plan.id}`)
      .expect(200);
    expect(detail.body.plan).toEqual(plan);

    await request(app).delete(`/api/job-plans/${plan.id}`).expect(204);
    const missing = await request(app)
      .get(`/api/job-plans/${plan.id}`)
      .expect(404);
    expect(missing.body.error.code).toBe("job_plan_not_found");
    await request(app).delete(`/api/job-plans/${plan.id}`).expect(404);
  });

  it("validates inputs and route IDs", async () => {
    const app = makeApp(makeTutorAI());

    const empty = await request(app)
      .post("/api/job-plans")
      .send({ jobDescriptions: [], level: "basics" })
      .expect(400);
    expect(empty.body.error.code).toBe("bad_request");

    await request(app)
      .post("/api/job-plans")
      .send({
        jobDescriptions: Array.from({ length: 6 }, () => JOB_DESCRIPTION_SAMPLE),
        level: "basics",
      })
      .expect(400);
    await request(app)
      .post("/api/job-plans")
      .send({
        jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
        level: "expert",
      })
      .expect(400);
    await request(app).get("/api/job-plans/bad").expect(400);
  });

  it("creates one course per problem and returns it on repeated requests", async () => {
    const tutorAI = makeTutorAI();
    const app = makeApp(tutorAI);
    const created = await request(app)
      .post("/api/job-plans")
      .send({
        jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
        level: "basics",
      })
      .expect(201);
    const plan = created.body.plan as {
      id: string;
      analysis: { problems: Array<{ id: string }> };
    };
    const problemId = plan.analysis.problems[0]!.id;

    const first = await request(app)
      .post(`/api/job-plans/${plan.id}/problems/${problemId}/course`)
      .expect(201);
    expect(first.body.course.profile.goal).toBe(
      makeJobAnalysisDraft().problems[0]!.learningGoal,
    );
    expect(first.body.plan.courseLinks).toHaveLength(1);

    const second = await request(app)
      .post(`/api/job-plans/${plan.id}/problems/${problemId}/course`)
      .expect(200);
    expect(second.body.course.id).toBe(first.body.course.id);
    expect(tutorAI.outlineCalls).toHaveLength(1);
  });

  it("maps missing plans, problems and unconfigured models", async () => {
    const app = makeApp(makeTutorAI());
    const created = await request(app)
      .post("/api/job-plans")
      .send({
        jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
        level: "basics",
      })
      .expect(201);
    const plan = created.body.plan as { id: string };

    const missingProblem = await request(app)
      .post(`/api/job-plans/${plan.id}/problems/job-problem-missing/course`)
      .expect(404);
    expect(missingProblem.body.error.code).toBe("job_problem_not_found");

    await request(app)
      .post(`/api/job-plans/job-plan-missing/problems/job-problem-0001/course`)
      .expect(404);

    const unavailable = makeApp(
      makeTutorAI(async () => {
        throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
      }),
    );
    const response = await request(unavailable)
      .post("/api/job-plans")
      .send({
        jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
        level: "basics",
      })
      .expect(503);
    expect(response.body.error.code).toBe("model_not_configured");
  });

  it("reports corrupt job plans as list warnings", async () => {
    const app = makeApp(makeTutorAI());
    const corruptId = "job-plan-corrupt-0001";
    await mkdir(path.join(dataDir, "job-plans", corruptId), {
      recursive: true,
    });
    await writeFile(
      path.join(dataDir, "job-plans", corruptId, "plan.json"),
      "{broken",
      "utf8",
    );

    const response = await request(app).get("/api/job-plans").expect(200);
    expect(response.body.plans).toEqual([]);
    expect(response.body.warnings).toEqual([
      {
        code: "corrupt_job_plan",
        file: `job-plans/${corruptId}/plan.json`,
        message: "plan.json 不是合法 JSON",
      },
    ]);
  });
});
