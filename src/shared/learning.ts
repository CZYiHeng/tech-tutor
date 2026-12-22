import { z } from "zod";
import {
  entityIdSchema,
  generationMetaSchema,
  isoTimestampSchema,
  unitKindSchema,
} from "./course.js";

const nonBlankString = (maxLength: number, label: string) =>
  z
    .string()
    .max(maxLength, `${label}过长`)
    .refine((value) => value.trim().length > 0, `${label}不能为空`);

export const textSubmissionSchema = z.object({
  type: z.literal("text"),
  content: nonBlankString(8000, "提交内容"),
});

export const documentSubmissionSchema = z.object({
  type: z.literal("document"),
  content: nonBlankString(12000, "设计文档"),
});

export const submissionSchema = z.discriminatedUnion("type", [
  textSubmissionSchema,
  documentSubmissionSchema,
]);

export const reviewOverallSchema = z.enum(["correct", "partial", "incorrect"]);
export const reviewCriterionResultSchema = z.enum(["met", "partial", "missing"]);
export const reviewLearningPlanSchema = z
  .string()
  .trim()
  .min(1, "学习计划不能为空")
  .max(1000, "学习计划过长");

export const reviewReferenceAnswerSchema = z
  .string()
  .trim()
  .min(1, "参考作答不能为空")
  .max(8000, "参考作答过长");

export const reviewCriterionSchema = z.object({
  criterion: z.string().trim().min(1).max(300),
  result: reviewCriterionResultSchema,
  evidence: z.string().trim().min(1).max(2000),
  comment: z.string().trim().min(1).max(2000),
  // 旧版本的评审事件可能没有学习计划；新评审使用下面的 required 版本。
  learningPlan: reviewLearningPlanSchema.optional(),
});

export const reviewResultSchema = z.object({
  overall: reviewOverallSchema,
  criteria: z.array(reviewCriterionSchema).min(1).max(12),
  feedback: z.string().trim().min(1).max(8000),
  nextStep: z.string().trim().min(1).max(2000),
  // 旧版本的评审事件可能没有参考作答；新的自检评审使用下面的 required 版本。
  referenceAnswer: reviewReferenceAnswerSchema.optional(),
});

export const reviewCriterionWithPlanSchema = reviewCriterionSchema.extend({
  learningPlan: reviewLearningPlanSchema,
});

export const reviewResultWithPlanSchema = reviewResultSchema.extend({
  criteria: z.array(reviewCriterionWithPlanSchema).min(1).max(12),
});

/**
 * 自检评审的新输出：逐条学习计划和一份完整的 AI 参考作答都必须存在。
 * 参考作答只在用户提交答案后随评审返回，作答前仍不暴露任何参考要点。
 */
export const checkReviewResultSchema = reviewResultWithPlanSchema.extend({
  referenceAnswer: reviewReferenceAnswerSchema,
});

export const focusLessonModeSchema = z.enum(["reinforce", "extend"]);

export const focusLessonRequestSchema = z
  .object({
    attemptId: entityIdSchema,
    criterionIndex: z.number().int().min(0).max(11),
  })
  .strict();

/**
 * 作答前可返回给客户端的问题与评分标准，不包含隐藏参考要点。
 * .strict() 保证客户端 DTO 不会意外接收 referencePoints。
 */
export const checkQuestionSchema = z
  .object({
    checkId: entityIdSchema,
    question: z.string().trim().min(1).max(1000),
    criteria: z.array(z.string().trim().min(1).max(300)).min(1).max(8),
  })
  .strict();

/**
 * 服务端保存的完整自检定义。referencePoints 不得出现在作答前的 API 响应中。
 */
export const checkDefinitionSchema = checkQuestionSchema
  .extend({
    referencePoints: z.array(z.string().trim().min(1).max(500)).min(1).max(12),
  })
  .strict();

export const reviewRequestSchema = z.object({
  criteria: z.array(z.string().trim().min(1).max(300)).min(1).max(12),
  referencePoints: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  submission: submissionSchema,
  context: z.string().trim().min(1).max(16000).optional(),
});

export type Submission = z.infer<typeof submissionSchema>;
export type ReviewResult = z.infer<typeof reviewResultSchema>;
export type ReviewCriterion = z.infer<typeof reviewCriterionSchema>;
export type ReviewCriterionWithPlan = z.infer<
  typeof reviewCriterionWithPlanSchema
>;
export type ReviewResultWithPlan = z.infer<typeof reviewResultWithPlanSchema>;
export type CheckReviewResult = z.infer<typeof checkReviewResultSchema>;
export type FocusLessonMode = z.infer<typeof focusLessonModeSchema>;
export type FocusLessonRequest = z.infer<typeof focusLessonRequestSchema>;
export type CheckQuestion = z.infer<typeof checkQuestionSchema>;
export type CheckDefinition = z.infer<typeof checkDefinitionSchema>;
export type ReviewRequest = z.infer<typeof reviewRequestSchema>;

const eventBaseShape = {
  id: entityIdSchema,
  at: isoTimestampSchema,
  unitId: unitKindSchema,
};

export const explanationEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("explanation"),
  data: z.object({
    content: z.string().min(1).max(60000),
  }),
  meta: generationMetaSchema,
});

export const chatEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("chat"),
  data: z.object({
    user: z.object({ content: nonBlankString(8000, "消息内容") }),
    assistant: z.object({ content: z.string().min(1).max(60000) }),
  }),
  meta: generationMetaSchema,
});

export const checkDefinitionEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("check.definition"),
  data: checkDefinitionSchema,
  meta: generationMetaSchema,
});

export const checkAttemptEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("check.attempt"),
  data: z.object({
    checkId: entityIdSchema,
    submission: textSubmissionSchema,
    review: reviewResultSchema,
  }),
  meta: generationMetaSchema,
});

export const checkSkipEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("check.skip"),
  data: z.object({
    checkId: entityIdSchema.nullable(),
  }),
});

export const focusLessonEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("focus.lesson"),
  data: z.object({
    attemptId: entityIdSchema,
    criterionIndex: z.number().int().min(0).max(11),
    mode: focusLessonModeSchema,
    criterion: z.string().trim().min(1).max(300),
    learningPlan: reviewLearningPlanSchema,
    content: z.string().min(1).max(60000),
  }),
  meta: generationMetaSchema,
});

export const taskSpecSchema = z
  .object({
    taskId: entityIdSchema,
    title: z.string().trim().min(1).max(120),
    goal: z.string().trim().min(1).max(800),
    deliverable: z.string().trim().min(1).max(800),
    constraints: z
      .array(z.string().trim().min(1).max(300))
      .min(1)
      .max(8),
    hints: z.array(z.string().trim().min(1).max(300)).max(6),
    criteria: z.array(z.string().trim().min(1).max(300)).min(2).max(8),
  })
  .strict();

const taskReferencePointsSchema = z
  .array(z.string().trim().min(1).max(500))
  .min(2)
  .max(12);

export const taskDefinitionSchema = taskSpecSchema
  .extend({
    referencePoints: taskReferencePointsSchema,
  })
  .strict();

export const taskDraftSchema = taskSpecSchema
  .omit({ taskId: true })
  .extend({
    referencePoints: taskReferencePointsSchema,
  })
  .strict();

export const taskDefinitionEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("task.definition"),
  data: taskDefinitionSchema,
  meta: generationMetaSchema,
});

export const taskAttemptEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("task.attempt"),
  data: z.object({
    taskId: entityIdSchema,
    submission: documentSubmissionSchema,
    review: reviewResultSchema,
  }),
  meta: generationMetaSchema,
});

export const taskSkipEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("task.skip"),
  data: z.object({
    taskId: entityIdSchema.nullable(),
  }),
});

/**
 * 示例是独立的 AI 学习活动，围绕本单元设计文档任务生成。
 * 只在任务首次提交后可用；内容不包含隐藏参考要点。
 */
export const exampleEventSchema = z.object({
  ...eventBaseShape,
  type: z.literal("example"),
  data: z.object({
    taskId: entityIdSchema,
    content: z.string().min(1).max(60000),
  }),
  meta: generationMetaSchema,
});

export const glossaryTermSchema = z
  .object({
    term: z.string().trim().min(1, "关键词不能为空").max(120, "关键词过长"),
    definition: z
      .string()
      .trim()
      .min(1, "关键词说明不能为空")
      .max(400, "关键词说明过长"),
    role: z.string().trim().min(1, "关键词作用不能为空").max(400, "关键词作用过长"),
    problem: z
      .string()
      .trim()
      .min(1, "关键词解决的问题不能为空")
      .max(400, "关键词解决的问题过长"),
  })
  .strict();

const glossaryTermListSchema = z
  .array(glossaryTermSchema)
  .min(1, "关键词表不能为空")
  .max(20, "关键词表过长")
  .superRefine((terms, ctx) => {
    const seen = new Set<string>();
    terms.forEach((item, index) => {
      const key = item.term.trim().toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, "term"],
          message: "关键词不能重复",
        });
      }
      seen.add(key);
    });
  });

export const glossaryTermsSchema = z
  .object({
    terms: glossaryTermListSchema,
  })
  .strict();

const glossarySourceFingerprintSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "关键词表来源指纹不合法");

/**
 * 课程级事件没有 unitId：它不属于某个单元，也不参与单元进度推导。
 */
export const glossaryEventSchema = z.object({
  id: entityIdSchema,
  at: isoTimestampSchema,
  type: z.literal("glossary"),
  data: glossaryTermsSchema
    .extend({
      sourceFingerprint: glossarySourceFingerprintSchema.optional(),
    })
    .strict(),
  meta: generationMetaSchema,
});

/**
 * 服务端存储的事件联合。后续任务/提交/评审/示例是新增成员，不修改已有成员。
 */
export const learningEventSchema = z.discriminatedUnion("type", [
  explanationEventSchema,
  chatEventSchema,
  checkDefinitionEventSchema,
  checkAttemptEventSchema,
  focusLessonEventSchema,
  glossaryEventSchema,
  checkSkipEventSchema,
  taskDefinitionEventSchema,
  taskAttemptEventSchema,
  taskSkipEventSchema,
  exampleEventSchema,
]);

/**
 * 客户端只接收经裁剪的事件：自检定义换成不含 referencePoints 的 checkQuestionSchema。
 */
export const clientCheckDefinitionEventSchema = checkDefinitionEventSchema.extend({
  data: checkQuestionSchema,
});

export const clientTaskDefinitionEventSchema = taskDefinitionEventSchema.extend({
  data: taskSpecSchema,
});

export const clientLearningEventSchema = z.discriminatedUnion("type", [
  explanationEventSchema,
  chatEventSchema,
  clientCheckDefinitionEventSchema,
  checkAttemptEventSchema,
  focusLessonEventSchema,
  glossaryEventSchema,
  checkSkipEventSchema,
  clientTaskDefinitionEventSchema,
  taskAttemptEventSchema,
  taskSkipEventSchema,
  exampleEventSchema,
]);

export type LearningEvent = z.infer<typeof learningEventSchema>;
export type ClientLearningEvent = z.infer<typeof clientLearningEventSchema>;
export type TextSubmission = z.infer<typeof textSubmissionSchema>;
export type DocumentSubmission = z.infer<typeof documentSubmissionSchema>;
export type TaskSpec = z.infer<typeof taskSpecSchema>;
export type TaskDefinition = z.infer<typeof taskDefinitionSchema>;
export type TaskDraft = z.infer<typeof taskDraftSchema>;
export type GlossaryTerm = z.infer<typeof glossaryTermSchema>;
export type GlossaryTerms = z.infer<typeof glossaryTermsSchema>;
export type LearningEventOfType<T extends LearningEvent["type"]> = Extract<LearningEvent, { type: T }>;
