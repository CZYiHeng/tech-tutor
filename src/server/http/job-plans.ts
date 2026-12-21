import express, { type Response } from "express";
import {
  createJobPlanInputSchema,
  entityIdSchema,
  jobPlanListResponseSchema,
  jobPlanResponseSchema,
  jobProblemCourseResponseSchema,
} from "../../shared/index.js";
import type { JobPlanService } from "../services/job-plan-service.js";
import { createResponseAbortSignal } from "./request-signal.js";

function jobPlanNotFound(res: Response): void {
  res.status(404).json({
    error: { code: "job_plan_not_found", message: "岗位学习计划不存在" },
  });
}

export function createJobPlansRouter(
  jobPlanService: JobPlanService,
): express.Router {
  const router = express.Router();

  router.get("/", async (_req, res) => {
    const result = await jobPlanService.list();
    res.json(jobPlanListResponseSchema.parse(result));
  });

  router.post("/", async (req, res) => {
    const input = createJobPlanInputSchema.parse(req.body);
    const plan = await jobPlanService.create(input, {
      signal: createResponseAbortSignal(res),
    });
    res.status(201).json(jobPlanResponseSchema.parse({ plan }));
  });

  router.get("/:id", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const plan = await jobPlanService.get(id);
    if (!plan) {
      jobPlanNotFound(res);
      return;
    }
    res.json(jobPlanResponseSchema.parse({ plan }));
  });

  router.delete("/:id", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const deleted = await jobPlanService.delete(id);
    if (!deleted) {
      jobPlanNotFound(res);
      return;
    }
    res.status(204).send();
  });

  router.post("/:id/problems/:problemId/course", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const problemId = entityIdSchema.parse(req.params.problemId);
    const result = await jobPlanService.createCourseFromProblem(id, problemId, {
      signal: createResponseAbortSignal(res),
    });
    res
      .status(result.created ? 201 : 200)
      .json(
        jobProblemCourseResponseSchema.parse({
          plan: result.plan,
          course: result.course,
        }),
      );
  });

  return router;
}
