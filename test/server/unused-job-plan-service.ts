import type { JobPlanService } from "../../src/server/services/job-plan-service.js";

export const unusedJobPlanService: JobPlanService = {
  list: async () => ({ plans: [], warnings: [] }),
  get: async () => null,
  create: async () => {
    throw new Error("job plan service should not be called in these tests");
  },
  createCourseFromProblem: async () => {
    throw new Error("job plan service should not be called in these tests");
  },
  delete: async () => false,
};
