import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  createModelRunnerFromConfig,
  createPromptRegistry,
  createRubricReviewer,
  createTaskRubricReviewer,
  createTutorAI,
  DEFAULT_PROMPTS_DIR,
  InMemoryAiUseCaseRegistry,
  PROMPT_MANIFEST_FILE,
  promptManifestSchema,
  type ModelRunner,
  type PromptManifest,
  type TutorAI,
} from "../src/server/ai/index.js";
import type { RubricReviewer } from "../src/shared/index.js";
import { loadConfig } from "../src/server/config.js";

export interface EvalRuntime {
  readonly modelId: string;
  readonly modelRunner: ModelRunner;
  readonly tutorAI: TutorAI;
  readonly reviewer: RubricReviewer;
  readonly taskReviewer: RubricReviewer;
  readonly promptManifest: PromptManifest;
  readonly promptManifestDigest: string;
}

/**
 * 用与服务器相同的配置、提示词注册表、模型运行器和 TutorAI 创建评测运行时。
 * 只读取模型名和提示词元数据进入报告；API Key 和 Base URL 不会进入报告。
 */
export async function createEvalRuntime(
  env: Record<string, string | undefined> = process.env,
): Promise<EvalRuntime> {
  const config = loadConfig(env);
  if (!config.model.configured) {
    throw new Error(
      "模型尚未配置：请先设置 TUTOR_BASE_URL 和 TUTOR_MODEL，运行 eval:prompts 需要真实模型。",
    );
  }

  const prompts = await createPromptRegistry();
  const modelRunner = createModelRunnerFromConfig(config.model);
  const useCases = new InMemoryAiUseCaseRegistry();
  const tutorAI = createTutorAI({ modelRunner, prompts, useCases });
  const reviewer = createRubricReviewer({
    modelRunner,
    prompts,
    useCases,
  });
  const taskReviewer = createTaskRubricReviewer({
    modelRunner,
    prompts,
    useCases,
  });

  const manifestRaw = await readFile(
    path.join(DEFAULT_PROMPTS_DIR, PROMPT_MANIFEST_FILE),
    "utf8",
  );
  const promptManifest = promptManifestSchema.parse(JSON.parse(manifestRaw));
  const promptManifestDigest = createHash("sha256")
    .update(JSON.stringify(promptManifest))
    .digest("hex");

  return {
    modelId: modelRunner.modelId,
    modelRunner,
    tutorAI,
    reviewer,
    taskReviewer,
    promptManifest,
    promptManifestDigest,
  };
}
