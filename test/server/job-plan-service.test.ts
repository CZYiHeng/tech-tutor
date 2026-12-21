import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ModelError } from "../../src/server/ai/index.js";
import {
  createCourseService,
  type CourseService,
} from "../../src/server/services/course-service.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import {
  createJobPlanService,
  type JobPlanService,
} from "../../src/server/services/job-plan-service.js";
import {
  createFileCourseStore,
  createFileJobPlanStore,
  type CourseStore,
  type JobPlanStore,
} from "../../src/server/store/index.js";
import type { JobAnalysisDraft } from "../../src/shared/index.js";
import { FakeTutorAI } from "./fake-tutor-ai.js";
import {
  JOB_DESCRIPTION_SAMPLE,
  makeJobAnalysisDraft,
  makeJobPlan,
} from "./fixtures.js";

let dataDir: string;
let jobPlanStore: JobPlanStore;
let courseStore: CourseStore;
let lock: InMemoryGenerationLock;
let tutorAI: FakeTutorAI;
let courseService: CourseService;
let service: JobPlanService;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-job-plan-service-"));
  jobPlanStore = createFileJobPlanStore(dataDir);
  courseStore = createFileCourseStore(dataDir);
  lock = new InMemoryGenerationLock();
  tutorAI = new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async () => ({
      draft: makeJobAnalysisDraft(),
      meta: { model: "fake-model", promptId: "job.analyze", promptVersion: "1" },
    }),
  );
  courseService = createCourseService({
    store: courseStore,
    tutorAI,
    generationLock: lock,
  });
  service = createJobPlanService({
    store: jobPlanStore,
    tutorAI,
    courseService,
    generationLock: lock,
    now: () => new Date("2026-12-20T00:00:00.000Z"),
    newId: (() => {
      let count = 0;
      return () => `job-${String(++count).padStart(4, "0")}`;
    })(),
  });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("JobPlanService", () => {
  it("creates a plan only after the analysis succeeds", async () => {
    const plan = await service.create({
      jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
      level: "basics",
    });

    expect(plan.id).toBe("job-0001");
    expect(plan.id).toBeDefined();
    expect(plan.analysis.targetRole).toBe("后端开发工程师（消息与缓存方向）");
    expect(plan.analysis.problems.map((problem) => problem.id)).toEqual([
      "job-0002",
      "job-0003",
    ]);
    expect(plan.courseLinks).toEqual([]);
    expect(plan.createdAt).toBe("2026-12-20T00:00:00.000Z");
    expect(await jobPlanStore.read(plan.id)).toEqual(plan);
    expect(tutorAI.jobAnalyzeCalls[0]?.input).toEqual({
      jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
      level: "basics",
    });
  });

  it("does not save a plan when analysis fails or is cancelled", async () => {
    const failingTutor = new FakeTutorAI(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      async () => {
        throw new ModelError("network", "无法连接模型服务");
      },
    );
    const failingService = createJobPlanService({
      store: jobPlanStore,
      tutorAI: failingTutor,
      courseService,
      generationLock: lock,
    });

    await expect(
      failingService.create({
        jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
        level: "basics",
      }),
    ).rejects.toMatchObject({ code: "network" });
    expect(await jobPlanStore.list()).toEqual({ plans: [], warnings: [] });

    const controller = new AbortController();
    const abortingTutor = new FakeTutorAI(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      async () => {
        controller.abort();
        return {
          draft: makeJobAnalysisDraft(),
          meta: {
            model: "fake-model",
            promptId: "job.analyze",
            promptVersion: "1",
          },
        };
      },
    );
    const abortingService = createJobPlanService({
      store: jobPlanStore,
      tutorAI: abortingTutor,
      courseService,
      generationLock: lock,
    });
    await expect(
      abortingService.create(
        { jobDescriptions: [JOB_DESCRIPTION_SAMPLE], level: "basics" },
        { signal: controller.signal },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(await jobPlanStore.list()).toEqual({ plans: [], warnings: [] });
  });

  it("creates a course from a problem and reuses an existing valid link", async () => {
    const plan = makeJobPlan();
    await jobPlanStore.create(plan);
    const problem = plan.analysis.problems[0]!;

    const result = await service.createCourseFromProblem(plan.id, problem.id);

    expect(result.created).toBe(true);
    expect(result.course.technology).toBe(problem.primaryTechnology);
    expect(result.course.profile).toEqual({
      level: plan.level,
      goal: problem.learningGoal,
    });
    expect(await courseStore.readCourse(result.course.id)).toEqual(result.course);
    expect(result.plan.courseLinks).toHaveLength(1);
    expect(result.plan.courseLinks[0]?.problemId).toBe(problem.id);

    const again = await service.createCourseFromProblem(plan.id, problem.id);
    expect(again.created).toBe(false);
    expect(again.course.id).toBe(result.course.id);
    expect(tutorAI.outlineCalls).toHaveLength(1);
    expect((await jobPlanStore.read(plan.id))?.courseLinks).toHaveLength(1);
  });

  it("replaces a stale course link and increments the course's updated time", async () => {
    const plan = makeJobPlan();
    await jobPlanStore.create(plan);
    const problem = plan.analysis.problems[0]!;
    const first = await service.createCourseFromProblem(plan.id, problem.id);
    await courseService.delete(first.course.id);

    const second = await service.createCourseFromProblem(plan.id, problem.id);

    expect(second.created).toBe(true);
    expect(second.course.id).not.toBe(first.course.id);
    expect(second.plan.courseLinks).toHaveLength(1);
    expect(second.plan.courseLinks[0]?.courseId).toBe(second.course.id);
  });

  it("rejects when the job plan is locked and does not modify it", async () => {
    const plan = makeJobPlan();
    await jobPlanStore.create(plan);
    const lease = lock.tryAcquire(`job-plan:${plan.id}`);

    await expect(
      service.createCourseFromProblem(plan.id, plan.analysis.problems[0]!.id),
    ).rejects.toMatchObject({ code: "job_generation_in_progress" });
    await expect(service.delete(plan.id)).rejects.toMatchObject({
      code: "job_generation_in_progress",
    });
    expect(await jobPlanStore.read(plan.id)).toEqual(plan);
    lease?.release();
  });

  it("rolls back a created course when saving the link fails", async () => {
    const plan = makeJobPlan();
    await jobPlanStore.create(plan);
    const failingStore: JobPlanStore = {
      list: () => jobPlanStore.list(),
      read: (id) => jobPlanStore.read(id),
      create: (item) => jobPlanStore.create(item),
      save: async () => {
        throw new Error("save failed");
      },
      delete: (id) => jobPlanStore.delete(id),
    };
    const failingService = createJobPlanService({
      store: failingStore,
      tutorAI,
      courseService,
      generationLock: lock,
    });
    const problem = plan.analysis.problems[0]!;

    await expect(
      failingService.createCourseFromProblem(plan.id, problem.id),
    ).rejects.toThrow("save failed");
    expect((await jobPlanStore.read(plan.id))?.courseLinks).toEqual([]);
    expect(await courseStore.listCourses()).toEqual({
      courses: [],
      warnings: [],
    });
  });

  it("deletes a plan without deleting its courses and reports missing records", async () => {
    const plan = makeJobPlan();
    await jobPlanStore.create(plan);
    const result = await service.createCourseFromProblem(
      plan.id,
      plan.analysis.problems[0]!.id,
    );

    expect(await service.delete(plan.id)).toBe(true);
    expect(await service.get(plan.id)).toBeNull();
    expect(await courseStore.readCourse(result.course.id)).toEqual(result.course);
    expect(await service.delete(plan.id)).toBe(false);
    await expect(
      service.createCourseFromProblem(plan.id, plan.analysis.problems[0]!.id),
    ).rejects.toMatchObject({ code: "job_plan_not_found" });
  });

  it("reports a missing problem and leaves the plan unchanged", async () => {
    const plan = makeJobPlan();
    await jobPlanStore.create(plan);

    await expect(
      service.createCourseFromProblem(plan.id, "job-problem-missing"),
    ).rejects.toMatchObject({ code: "job_problem_not_found" });
    expect(await jobPlanStore.read(plan.id)).toEqual(plan);
  });
});
