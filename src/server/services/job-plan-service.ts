import { randomUUID } from "node:crypto";
import {
  createJobPlanInputSchema,
  jobPlanSchema,
  summarizeJobPlan,
  type Course,
  type CreateJobPlanInput,
  type JobPlan,
  type JobPlanSummary,
} from "../../shared/index.js";
import { ModelError } from "../ai/model-runner.js";
import type { TutorAI } from "../ai/tutor-ai.js";
import type { JobPlanStore, JobPlanWarning } from "../store/job-plan-store.js";
import type { CourseService } from "./course-service.js";
import { ServiceError } from "./errors.js";
import type { GenerationLock } from "./generation-lock.js";

export interface JobPlanListSummaryResult {
  readonly plans: JobPlanSummary[];
  readonly warnings: JobPlanWarning[];
}

export interface ProblemCourseResult {
  readonly plan: JobPlan;
  readonly course: Course;
  readonly created: boolean;
}

export interface JobPlanService {
  list(): Promise<JobPlanListSummaryResult>;
  get(id: string): Promise<JobPlan | null>;
  create(
    input: CreateJobPlanInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<JobPlan>;
  createCourseFromProblem(
    planId: string,
    problemId: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ProblemCourseResult>;
  delete(id: string): Promise<boolean>;
}

export interface JobPlanServiceOptions {
  readonly store: JobPlanStore;
  readonly tutorAI: TutorAI;
  readonly courseService: CourseService;
  readonly generationLock: GenerationLock;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

export function createJobPlanService({
  store,
  tutorAI,
  courseService,
  generationLock,
  now = () => new Date(),
  newId = () => randomUUID(),
}: JobPlanServiceOptions): JobPlanService {
  return {
    async list() {
      const result = await store.list();
      return {
        plans: result.plans.map(summarizeJobPlan),
        warnings: result.warnings,
      };
    },

    async get(id) {
      return store.read(id);
    },

    async create(input, options = {}) {
      const validatedInput = createJobPlanInputSchema.parse(input);
      const { draft, meta } = await tutorAI.jobAnalyze(
        {
          jobDescriptions: validatedInput.jobDescriptions,
          level: validatedInput.level,
        },
        { signal: options.signal },
      );
      if (options.signal?.aborted) {
        throw new ModelError("aborted", "模型请求已取消。");
      }

      const timestamp = now().toISOString();
      const plan = jobPlanSchema.parse({
        schemaVersion: 1,
        id: newId(),
        level: validatedInput.level,
        jobDescriptions: validatedInput.jobDescriptions,
        analysis: {
          targetRole: draft.targetRole,
          summary: draft.summary,
          problems: draft.problems.map((problem) => ({
            ...problem,
            id: newId(),
          })),
          meta,
        },
        courseLinks: [],
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      await store.create(plan);
      return plan;
    },

    async createCourseFromProblem(planId, problemId, options = {}) {
      const lease = generationLock.tryAcquire(`job-plan:${planId}`);
      if (!lease) {
        throw new ServiceError(
          "job_generation_in_progress",
          "岗位计划正在生成内容，请稍后再试。",
        );
      }

      try {
        const plan = await store.read(planId);
        if (!plan) {
          throw new ServiceError("job_plan_not_found", "岗位学习计划不存在");
        }
        const problem = plan.analysis.problems.find(
          (item) => item.id === problemId,
        );
        if (!problem) {
          throw new ServiceError("job_problem_not_found", "岗位问题不存在");
        }

        const existingLink = plan.courseLinks.find(
          (link) => link.problemId === problemId,
        );
        if (existingLink) {
          const existingCourse = await courseService.get(existingLink.courseId);
          if (existingCourse) {
            return { plan, course: existingCourse, created: false };
          }
        }

        const course = await courseService.create(
          {
            technology: problem.primaryTechnology,
            profile: {
              level: plan.level,
              goal: problem.learningGoal,
            },
          },
          { signal: options.signal },
        );
        if (options.signal?.aborted) {
          await courseService.delete(course.id).catch(() => undefined);
          throw new ModelError("aborted", "模型请求已取消。");
        }

        const timestamp = now().toISOString();
        const updatedPlan = jobPlanSchema.parse({
          ...plan,
          courseLinks: [
            ...plan.courseLinks.filter((link) => link.problemId !== problemId),
            {
              problemId,
              courseId: course.id,
              createdAt: timestamp,
            },
          ],
          updatedAt: timestamp,
        });

        try {
          await store.save(updatedPlan);
        } catch (error) {
          await courseService.delete(course.id).catch(() => undefined);
          throw error;
        }
        return { plan: updatedPlan, course, created: true };
      } finally {
        lease.release();
      }
    },

    async delete(id) {
      const lease = generationLock.tryAcquire(`job-plan:${id}`);
      if (!lease) {
        throw new ServiceError(
          "job_generation_in_progress",
          "岗位计划正在生成内容，请稍后再试。",
        );
      }
      try {
        return await store.delete(id);
      } finally {
        lease.release();
      }
    },
  };
}
