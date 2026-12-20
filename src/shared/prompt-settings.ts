import { z } from "zod";
import { entityIdSchema, isoTimestampSchema } from "./course.js";

export const MAX_PROMPT_FILE_CHARS = 8_000;
export const MAX_PROMPT_FILES_CHARS = 12_000;
export const MAX_PROMPT_REVISIONS = 20;

export const promptIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9._-]{0,63}$/, "提示词 ID 不合法");
export const promptVersionSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,31}$/, "提示词版本不合法");
export const promptFileNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/, "提示词文件名不合法");

const promptFileContentSchema = z
  .string()
  .max(MAX_PROMPT_FILE_CHARS, `提示词内容不能超过 ${MAX_PROMPT_FILE_CHARS} 字符`)
  .refine(
    (value) => value.trim().length > 0,
    "提示词内容不能为空",
  );

const promptEffectiveVersionSchema = z.string().trim().min(1).max(80);
const warningSchema = z.string().min(1).max(1000).nullable();

export const promptSettingFileSummarySchema = z
  .object({
    name: promptFileNameSchema,
    isOverridden: z.boolean(),
  })
  .strict();

export const promptSettingFileDetailSchema = z
  .object({
    name: promptFileNameSchema,
    content: promptFileContentSchema,
    isOverridden: z.boolean(),
  })
  .strict();

export const promptRevisionSchema = z
  .object({
    id: entityIdSchema,
    savedAt: isoTimestampSchema,
    effectiveVersion: promptEffectiveVersionSchema,
    isCurrent: z.boolean(),
    files: z
      .array(
        z
          .object({
            name: promptFileNameSchema,
            content: promptFileContentSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const promptSettingSummarySchema = z
  .object({
    id: promptIdSchema,
    version: promptVersionSchema,
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(600),
    isCustom: z.boolean(),
    effectiveVersion: promptEffectiveVersionSchema,
    revisionCount: z.number().int().min(0).max(MAX_PROMPT_REVISIONS),
    updatedAt: isoTimestampSchema.nullable(),
    files: z.array(promptSettingFileSummarySchema).min(1),
  })
  .strict();

export const promptSettingDetailSchema = promptSettingSummarySchema
  .extend({
    files: z.array(promptSettingFileDetailSchema).min(1),
    revisions: z.array(promptRevisionSchema).max(MAX_PROMPT_REVISIONS),
  })
  .strict();

export const promptSettingsListResponseSchema = z
  .object({
    prompts: z.array(promptSettingSummarySchema),
    warning: warningSchema,
  })
  .strict();

export const promptSettingResponseSchema = z
  .object({
    prompt: promptSettingDetailSchema,
    warning: warningSchema,
  })
  .strict();

export const promptSettingUpdateSchema = z
  .object({
    files: z.record(promptFileNameSchema, promptFileContentSchema),
  })
  .strict()
  .superRefine((value, ctx) => {
    const total = Object.values(value.files).reduce(
      (sum, content) => sum + content.length,
      0,
    );
    if (total > MAX_PROMPT_FILES_CHARS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["files"],
        message: `提示词内容合计不能超过 ${MAX_PROMPT_FILES_CHARS} 字符`,
      });
    }
  });

export const promptRollbackInputSchema = z
  .object({
    revisionId: entityIdSchema,
  })
  .strict();

export type PromptSettingFileSummary = z.infer<
  typeof promptSettingFileSummarySchema
>;
export type PromptSettingFileDetail = z.infer<
  typeof promptSettingFileDetailSchema
>;
export type PromptRevision = z.infer<typeof promptRevisionSchema>;
export type PromptSettingSummary = z.infer<typeof promptSettingSummarySchema>;
export type PromptSettingDetail = z.infer<typeof promptSettingDetailSchema>;
export type PromptSettingsListResponse = z.infer<
  typeof promptSettingsListResponseSchema
>;
export type PromptSettingResponse = z.infer<
  typeof promptSettingResponseSchema
>;
export type PromptSettingUpdate = z.infer<typeof promptSettingUpdateSchema>;
export type PromptRollbackInput = z.infer<typeof promptRollbackInputSchema>;
