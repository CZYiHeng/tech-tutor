import { z } from "zod";
import {
  entityIdSchema,
  generationMetaSchema,
  isoTimestampSchema,
  learnerLevelSchema,
} from "./course.js";

export const MAX_JOB_DESCRIPTIONS = 5;
export const MAX_JOB_DESCRIPTION_LENGTH = 6000;
export const MAX_TOTAL_JOB_DESCRIPTION_LENGTH = 12000;
export const MAX_JOB_PROBLEMS = 8;
export const MAX_JOB_EVIDENCE = 4;

const jobDescriptionSchema = z
  .string()
  .trim()
  .min(1, "岗位描述不能为空")
  .max(MAX_JOB_DESCRIPTION_LENGTH, "单条岗位描述过长");

export const jobDescriptionsSchema = z
  .array(jobDescriptionSchema)
  .min(1, "至少输入一条岗位描述")
  .max(MAX_JOB_DESCRIPTIONS, `最多输入 ${MAX_JOB_DESCRIPTIONS} 条岗位描述`)
  .superRefine((descriptions, ctx) => {
    const total = descriptions.reduce((sum, text) => sum + text.length, 0);
    if (total > MAX_TOTAL_JOB_DESCRIPTION_LENGTH) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `岗位描述总长度不能超过 ${MAX_TOTAL_JOB_DESCRIPTION_LENGTH} 字符`,
      });
    }
  });

export const createJobPlanInputSchema = z
  .object({
    jobDescriptions: jobDescriptionsSchema,
    level: learnerLevelSchema,
  })
  .strict();

export const jobProblemPrioritySchema = z.enum(["high", "medium", "low"]);

export const jobEvidenceSchema = z
  .object({
    jobIndex: z.number().int().min(0).max(MAX_JOB_DESCRIPTIONS - 1),
    quote: z.string().trim().min(1).max(400),
  })
  .strict();

export const jobProblemDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(600),
    whyItMatters: z.string().trim().min(1).max(500),
    learningGoal: z.string().trim().min(1).max(400),
    primaryTechnology: z.string().trim().min(1).max(100),
    skills: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
    priority: jobProblemPrioritySchema,
    evidence: z
      .array(jobEvidenceSchema)
      .min(1)
      .max(MAX_JOB_EVIDENCE),
  })
  .strict();

export const jobAnalysisDraftSchema = z
  .object({
    targetRole: z.string().trim().min(1).max(120),
    summary: z.string().trim().min(1).max(1500),
    problems: z.array(jobProblemDraftSchema).min(1).max(MAX_JOB_PROBLEMS),
  })
  .strict();

export const jobProblemSchema = jobProblemDraftSchema
  .extend({ id: entityIdSchema })
  .strict();

export const jobAnalysisSchema = z
  .object({
    targetRole: z.string().trim().min(1).max(120),
    summary: z.string().trim().min(1).max(1500),
    problems: z.array(jobProblemSchema).min(1).max(MAX_JOB_PROBLEMS),
    meta: generationMetaSchema,
  })
  .strict();

export const jobCourseLinkSchema = z
  .object({
    problemId: entityIdSchema,
    courseId: entityIdSchema,
    createdAt: isoTimestampSchema,
  })
  .strict();

export const jobPlanSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: entityIdSchema,
    level: learnerLevelSchema,
    jobDescriptions: jobDescriptionsSchema,
    analysis: jobAnalysisSchema,
    courseLinks: z.array(jobCourseLinkSchema).max(MAX_JOB_PROBLEMS),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((plan, ctx) => {
    const problemIds = new Set(plan.analysis.problems.map((problem) => problem.id));
    const linkedProblemIds = new Set<string>();
    plan.courseLinks.forEach((link, index) => {
      if (!problemIds.has(link.problemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["courseLinks", index, "problemId"],
          message: "课程链接必须指向计划中的问题",
        });
      }
      if (linkedProblemIds.has(link.problemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["courseLinks", index, "problemId"],
          message: "同一个问题只能关联一门课程",
        });
      }
      linkedProblemIds.add(link.problemId);
    });
  });

export const jobPlanSummarySchema = z
  .object({
    id: entityIdSchema,
    targetRole: z.string().trim().min(1).max(120),
    summary: z.string().trim().min(1).max(1500),
    level: learnerLevelSchema,
    problemCount: z.number().int().nonnegative(),
    linkedCourseCount: z.number().int().nonnegative(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export type JobProblemPriority = z.infer<typeof jobProblemPrioritySchema>;
export type JobEvidence = z.infer<typeof jobEvidenceSchema>;
export type JobProblemDraft = z.infer<typeof jobProblemDraftSchema>;
export type JobAnalysisDraft = z.infer<typeof jobAnalysisDraftSchema>;
export type JobProblem = z.infer<typeof jobProblemSchema>;
export type JobAnalysis = z.infer<typeof jobAnalysisSchema>;
export type JobCourseLink = z.infer<typeof jobCourseLinkSchema>;
export type JobPlan = z.infer<typeof jobPlanSchema>;
export type JobPlanSummary = z.infer<typeof jobPlanSummarySchema>;
export type CreateJobPlanInput = z.infer<typeof createJobPlanInputSchema>;

export function summarizeJobPlan(plan: JobPlan): JobPlanSummary {
  return {
    id: plan.id,
    targetRole: plan.analysis.targetRole,
    summary: plan.analysis.summary,
    level: plan.level,
    problemCount: plan.analysis.problems.length,
    linkedCourseCount: plan.courseLinks.length,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}
