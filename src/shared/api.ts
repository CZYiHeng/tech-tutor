import { z } from "zod";
import {
  courseSchema,
  courseProgressSchema,
  courseProgressViewSchema,
  entityIdSchema,
  learnerProfileSchema,
  outlineSectionsSchema,
  technologySchema,
  unitKindSchema,
} from "./course.js";
import {
  checkAttemptEventSchema,
  checkQuestionSchema,
  checkSkipEventSchema,
  clientLearningEventSchema,
  documentSubmissionSchema,
  glossaryEventSchema,
  taskAttemptEventSchema,
  taskSkipEventSchema,
  taskSpecSchema,
  textSubmissionSchema,
} from "./learning.js";
import {
  jobPlanSchema,
  jobPlanSummarySchema,
} from "./job-plan.js";

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
  }),
});

export const healthResponseSchema = z
  .object({
    status: z.literal("ok"),
    configured: z.boolean(),
    model: z.string().trim().min(1).max(200).nullable(),
  })
  .strict()
  .superRefine((health, ctx) => {
    if (health.configured && health.model === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["model"],
        message: "配置模型时模型名不能为空",
      });
    }
    if (!health.configured && health.model !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["model"],
        message: "未配置模型时模型名必须为空",
      });
    }
  });

/**
 * 各端点的请求体和响应契约随对应小计划加入；所有客户端读取都要能通过这些 schema。
 */
export const createCourseInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema,
  })
  .strict();

export const outlineEditInputSchema = z
  .object({
    sections: outlineSectionsSchema,
  })
  .strict();

export const chatRequestSchema = z
  .object({
    question: z.string().trim().min(1, "问题不能为空").max(8000, "问题过长"),
    // 旧客户端省略 unit 时，服务端继续使用课程当前单元。
    unit: unitKindSchema.optional(),
  })
  .strict();

/**
 * PATCH /api/courses/:id/state 的完整进度对象：两个字段一起替换当前进度。
 */
export const courseStateUpdateInputSchema = courseProgressSchema.strict();

export const apiWarningSchema = z.object({
  code: z.enum(["corrupt_course", "corrupt_event", "corrupt_job_plan"]),
  file: z.string().min(1),
  line: z.number().int().positive().optional(),
  message: z.string().min(1),
});

export const courseResponseSchema = z.object({
  course: courseSchema,
});

export const courseListResponseSchema = z.object({
  courses: z.array(courseSchema),
  warnings: z.array(apiWarningSchema),
});

export const courseDetailResponseSchema = z.object({
  course: courseSchema,
  activities: z.array(clientLearningEventSchema),
  progress: courseProgressViewSchema,
  rendered: z.record(entityIdSchema, z.string()),
  warnings: z.array(apiWarningSchema),
});

export const checkQuestionResponseSchema = z.object({
  check: checkQuestionSchema,
});

export const checkAttemptInputSchema = z
  .object({
    submission: textSubmissionSchema,
  })
  .strict();

export const checkAttemptResponseSchema = z.object({
  event: checkAttemptEventSchema,
  // 这是 AI 按评分标准给出的反馈，不是客观验证。
  assessment: z.literal("feedback"),
});

export const checkSkipResponseSchema = z.object({
  event: checkSkipEventSchema,
});

export const glossaryResponseSchema = z.object({
  event: glossaryEventSchema,
});

export const jobPlanListResponseSchema = z.object({
  plans: z.array(jobPlanSummarySchema),
  warnings: z.array(apiWarningSchema),
});

export const jobPlanResponseSchema = z.object({
  plan: jobPlanSchema,
});

export const jobProblemCourseResponseSchema = z.object({
  plan: jobPlanSchema,
  course: courseSchema,
});

export const taskSpecResponseSchema = z.object({
  task: taskSpecSchema,
});

export const taskAttemptInputSchema = z
  .object({
    submission: documentSubmissionSchema,
  })
  .strict();

export const taskAttemptResponseSchema = z.object({
  event: taskAttemptEventSchema,
  // 这是 AI 按评分标准给出的反馈，不是客观验证。
  assessment: z.literal("feedback"),
});

export const taskSkipResponseSchema = z.object({
  event: taskSkipEventSchema,
});

export const deltaStreamPayloadSchema = z.object({ text: z.string() });

export const doneStreamPayloadSchema = z.object({
  event: clientLearningEventSchema,
  html: z.string(),
});

export const errorStreamPayloadSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});

/**
 * SSE 事件名与载荷。传输层使用 event: <name>，data 为对应载荷的 JSON。
 */
export const streamEventSchemas = {
  delta: deltaStreamPayloadSchema,
  done: doneStreamPayloadSchema,
  error: errorStreamPayloadSchema,
} as const;

export type ApiError = z.infer<typeof apiErrorSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ApiWarning = z.infer<typeof apiWarningSchema>;
export type CreateCourseInput = z.infer<typeof createCourseInputSchema>;
export type OutlineEditInput = z.infer<typeof outlineEditInputSchema>;
export type CourseResponse = z.infer<typeof courseResponseSchema>;
export type CourseListResponse = z.infer<typeof courseListResponseSchema>;
export type JobPlanListResponse = z.infer<typeof jobPlanListResponseSchema>;
export type JobPlanResponse = z.infer<typeof jobPlanResponseSchema>;
export type JobProblemCourseResponse = z.infer<typeof jobProblemCourseResponseSchema>;
export type CourseDetailResponse = z.infer<typeof courseDetailResponseSchema>;
export type CourseStateUpdateInput = z.infer<typeof courseStateUpdateInputSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type CheckQuestionResponse = z.infer<typeof checkQuestionResponseSchema>;
export type CheckAttemptInput = z.infer<typeof checkAttemptInputSchema>;
export type CheckAttemptResponse = z.infer<typeof checkAttemptResponseSchema>;
export type CheckSkipResponse = z.infer<typeof checkSkipResponseSchema>;
export type GlossaryResponse = z.infer<typeof glossaryResponseSchema>;
export type TaskSpecResponse = z.infer<typeof taskSpecResponseSchema>;
export type TaskAttemptInput = z.infer<typeof taskAttemptInputSchema>;
export type TaskAttemptResponse = z.infer<typeof taskAttemptResponseSchema>;
export type TaskSkipResponse = z.infer<typeof taskSkipResponseSchema>;
export type StreamEventName = keyof typeof streamEventSchemas;
export type StreamEventPayload<T extends StreamEventName> = z.infer<
  (typeof streamEventSchemas)[T]
>;
export type StreamEvent = {
  [K in StreamEventName]: { event: K; data: StreamEventPayload<K> };
}[StreamEventName];
