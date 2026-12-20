import { z } from "zod";

const MAX_BASE_URL_LENGTH = 2048;
const MAX_MODEL_ID_LENGTH = 200;
const MAX_API_KEY_LENGTH = 4096;

export const MODEL_NOT_CONFIGURED_MESSAGE =
  "模型尚未配置：请在模型设置中填写 API 地址和模型。";

/**
 * 把用户填写的模型地址规范成 OpenAI 兼容接口的根地址。
 * 只允许 http/https，不把可能出现在 URL 中的凭据带入浏览器。
 */
export function normalizeModelBaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_BASE_URL_LENGTH) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username.length > 0 || url.password.length > 0) return null;
  if (url.search.length > 0 || url.hash.length > 0) return null;

  const pathname = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${pathname}`;
}

export const modelBaseUrlSchema = z
  .string()
  .trim()
  .min(1, "API 地址不能为空")
  .max(MAX_BASE_URL_LENGTH, "API 地址过长")
  .superRefine((value, ctx) => {
    if (normalizeModelBaseUrl(value) === null) {
      ctx.addIssue({
        code: "custom",
        message:
          "API 地址必须是合法的 http/https 地址，且不能包含用户名、密码、查询参数或片段",
      });
    }
  })
  .transform((value) => normalizeModelBaseUrl(value) ?? value);

export const modelIdSchema = z
  .string()
  .trim()
  .min(1, "模型 ID 不能为空")
  .max(MAX_MODEL_ID_LENGTH, "模型 ID 过长");

export const modelApiKeySchema = z
  .string()
  .trim()
  .min(1, "API Key 不能为空")
  .max(MAX_API_KEY_LENGTH, "API Key 过长");

export const modelSettingsUpdateSchema = z
  .object({
    baseUrl: modelBaseUrlSchema,
    model: modelIdSchema,
    apiKey: modelApiKeySchema.nullable().optional(),
  })
  .strict();

export const modelSettingsSourceSchema = z.enum(["ui", "env", "none"]);

export const modelSettingsViewSchema = z
  .object({
    configured: z.boolean(),
    baseUrl: modelBaseUrlSchema.nullable(),
    model: modelIdSchema.nullable(),
    hasApiKey: z.boolean(),
    source: modelSettingsSourceSchema,
    hasSavedConfig: z.boolean(),
    warning: z.string().nullable(),
  })
  .strict()
  .superRefine((settings, ctx) => {
    if (settings.configured && (settings.baseUrl === null || settings.model === null)) {
      ctx.addIssue({
        code: "custom",
        path: ["configured"],
        message: "已配置模型时 API 地址和模型 ID 都不能为空",
      });
    }
  });

export const modelConnectionTestRequestSchema = z.object({}).strict();

export const modelConnectionTestResponseSchema = z
  .object({ ok: z.literal(true) })
  .strict();

export type ModelSettingsSource = z.infer<typeof modelSettingsSourceSchema>;
export type ModelSettingsUpdate = z.infer<typeof modelSettingsUpdateSchema>;
export type ModelSettingsView = z.infer<typeof modelSettingsViewSchema>;
export type ModelConnectionTestResponse = z.infer<
  typeof modelConnectionTestResponseSchema
>;
