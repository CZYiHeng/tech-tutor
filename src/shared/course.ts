import { z } from "zod";

export const UNIT_KINDS = [
  "problem",
  "model",
  "mechanism",
  "implementation",
  "boundary",
] as const;

export type UnitKind = (typeof UNIT_KINDS)[number];
export const unitKindSchema = z.enum(UNIT_KINDS);

export const LEARNER_LEVELS = ["beginner", "basics", "practiced", "advanced"] as const;

export type LearnerLevel = (typeof LEARNER_LEVELS)[number];
export const learnerLevelSchema = z.enum(LEARNER_LEVELS);

export const entityIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{7,63}$/, "ID 必须是 8–64 位小写字母、数字或连字符");

export const isoTimestampSchema = z.string().datetime({ offset: true });

export const technologySchema = z.string().trim().min(1, "技术名不能为空").max(100, "技术名过长");

export const learnerProfileSchema = z.object({
  level: learnerLevelSchema,
  goal: z.string().trim().max(500, "学习目标过长").default(""),
});

export const generationMetaSchema = z.object({
  model: z.string().trim().min(1).max(200),
  promptId: z.string().trim().min(1).max(100),
  promptVersion: z.string().trim().min(1).max(80),
});

export const confidenceSchema = z.enum(["high", "medium", "low"]);

export const outlineSectionSchema = z.object({
  kind: unitKindSchema,
  title: z.string().trim().min(1, "单元标题不能为空").max(120, "单元标题过长"),
  focus: z.string().trim().min(1, "单元重点不能为空").max(600, "单元重点过长"),
});

/**
 * 五个单元必须齐全，且顺序固定；大纲只能修改 title/focus。
 */
export const outlineSectionsSchema = z
  .array(outlineSectionSchema)
  .length(UNIT_KINDS.length)
  .superRefine((sections, ctx) => {
    sections.forEach((section, index) => {
      if (section.kind !== UNIT_KINDS[index]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, "kind"],
          message: `第 ${index + 1} 个单元必须是 ${UNIT_KINDS[index]}`,
        });
      }
    });
  });

export const outlineSchema = z.object({
  title: z.string().trim().min(1).max(120),
  oneLine: z.string().trim().min(1).max(500),
  recognizedAs: z.string().trim().min(1).max(300),
  scope: z.string().trim().min(1).max(1000),
  assumptions: z.array(z.string().trim().min(1).max(500)).max(8),
  confidence: confidenceSchema,
  sections: outlineSectionsSchema,
});

export const courseProgressSchema = z.object({
  currentUnitId: unitKindSchema,
  completedUnits: z
    .array(unitKindSchema)
    .max(UNIT_KINDS.length)
    .refine((units) => new Set(units).size === units.length, "已完成单元不能重复"),
});

export const checkStatusSchema = z.enum([
  "not_started",
  "defined",
  "attempted",
  "skipped",
]);
export const taskStatusSchema = checkStatusSchema;

export const unitProgressViewSchema = z.object({
  unitId: unitKindSchema,
  completed: z.boolean(),
  explanationAvailable: z.boolean(),
  checkStatus: checkStatusSchema,
  attemptCount: z.number().int().nonnegative(),
  latestCheckId: entityIdSchema.nullable(),
  taskStatus: taskStatusSchema,
  taskAttemptCount: z.number().int().nonnegative(),
  latestTaskId: entityIdSchema.nullable(),
});

export const courseProgressViewSchema = courseProgressSchema
  .extend({
    units: z.array(unitProgressViewSchema).length(UNIT_KINDS.length),
  })
  .superRefine((progress, ctx) => {
    progress.units.forEach((unit, index) => {
      if (unit.unitId !== UNIT_KINDS[index]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["units", index, "unitId"],
          message: `第 ${index + 1} 个进度单元必须是 ${UNIT_KINDS[index]}`,
        });
      }
    });
  });

export const courseSchema = z.object({
  schemaVersion: z.literal(1),
  id: entityIdSchema,
  technology: technologySchema,
  profile: learnerProfileSchema,
  outline: outlineSchema,
  outlineMeta: generationMetaSchema,
  progress: courseProgressSchema,
  createdAt: isoTimestampSchema,
  updatedAt: isoTimestampSchema,
});

export type LearnerProfile = z.infer<typeof learnerProfileSchema>;
export type GenerationMeta = z.infer<typeof generationMetaSchema>;
export type Outline = z.infer<typeof outlineSchema>;
export type OutlineSection = z.infer<typeof outlineSectionSchema>;
export type CourseProgress = z.infer<typeof courseProgressSchema>;
export type CheckStatus = z.infer<typeof checkStatusSchema>;
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type UnitProgressView = z.infer<typeof unitProgressViewSchema>;
export type CourseProgressView = z.infer<typeof courseProgressViewSchema>;
export type Course = z.infer<typeof courseSchema>;
