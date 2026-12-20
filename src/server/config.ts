import { z } from "zod";
import { modelBaseUrlSchema } from "../shared/index.js";

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const optionalString = z.preprocess(emptyToUndefined, z.string().trim().optional());
const optionalUrl = z.preprocess(
  emptyToUndefined,
  modelBaseUrlSchema.optional(),
);

const envSchema = z.object({
  TUTOR_BASE_URL: optionalUrl,
  TUTOR_API_KEY: optionalString,
  TUTOR_MODEL: optionalString,
  TUTOR_PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65535).default(4310),
  ),
  TUTOR_DATA_DIR: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, "TUTOR_DATA_DIR 不能为空").optional(),
  ),
});

export interface AppConfig {
  port: number;
  dataDir: string;
  model: {
    baseUrl: string | null;
    apiKey: string | null;
    model: string | null;
    configured: boolean;
  };
}

/**
 * 读取并校验环境变量。模型配置缺失不算错误：应用仍应启动，
 * 由健康接口和界面提示用户配置，而不是在启动阶段失败。
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("; ");
    throw new Error(`环境配置无效：${details}`);
  }

  const data = parsed.data;
  const baseUrl = data.TUTOR_BASE_URL ?? null;
  const model = data.TUTOR_MODEL ?? null;

  return {
    port: data.TUTOR_PORT,
    dataDir: data.TUTOR_DATA_DIR ?? "./data",
    model: {
      baseUrl,
      apiKey: data.TUTOR_API_KEY ?? null,
      model,
      configured: baseUrl !== null && model !== null,
    },
  };
}
