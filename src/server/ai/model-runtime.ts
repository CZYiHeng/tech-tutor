import type { RubricReviewer } from "../../shared/index.js";
import type { AppConfig } from "../config.js";
import type { ModelRunner } from "./model-runner.js";
import { createModelRunnerFromConfig } from "./ai-sdk-model-runner.js";
import type { PromptRegistry } from "./prompt-registry.js";
import {
  createUnavailableRubricReviewer,
  createRubricReviewer,
  createTaskRubricReviewer,
} from "./rubric-reviewer.js";
import {
  createTutorAI,
  createUnavailableTutorAI,
  type TutorAI,
} from "./tutor-ai.js";
import { InMemoryAiUseCaseRegistry } from "./use-case-registry.js";

export interface ActiveModelRuntime {
  readonly modelId: string | null;
  readonly runner: ModelRunner | null;
  readonly tutorAI: TutorAI;
  readonly rubricReviewer: RubricReviewer;
  readonly taskReviewer: RubricReviewer;
}

export type ModelRuntimeFactory = (
  config: AppConfig["model"],
) => ActiveModelRuntime;

/**
 * 按一份固定的模型配置构造一套运行时。模型设置切换时整套替换，
 * 已开始的生成继续使用旧实例，避免一次生成中途切换供应商。
 */
export function createModelRuntime(
  config: AppConfig["model"],
  prompts: PromptRegistry,
): ActiveModelRuntime {
  if (
    !config.configured ||
    config.baseUrl === null ||
    config.model === null
  ) {
    return {
      modelId: config.model,
      runner: null,
      tutorAI: createUnavailableTutorAI(),
      rubricReviewer: createUnavailableRubricReviewer(),
      taskReviewer: createUnavailableRubricReviewer(),
    };
  }

  const runner = createModelRunnerFromConfig(config);
  const useCases = new InMemoryAiUseCaseRegistry();
  return {
    modelId: runner.modelId,
    runner,
    tutorAI: createTutorAI({ modelRunner: runner, prompts, useCases }),
    rubricReviewer: createRubricReviewer({
      modelRunner: runner,
      prompts,
      useCases,
    }),
    taskReviewer: createTaskRubricReviewer({
      modelRunner: runner,
      prompts,
      useCases,
    }),
  };
}

export function createStandardModelRuntimeFactory(
  prompts: PromptRegistry,
): ModelRuntimeFactory {
  return (config) => createModelRuntime(config, prompts);
}

/**
 * 服务层只在创建时拿到这两个对象。每次调用读取当前运行时，
 * 因此设置更新后新请求自动切换，而调用中的方法持有自己的实例。
 */
export function createModelDelegates(
  getActive: () => ActiveModelRuntime,
): {
  readonly tutorAI: TutorAI;
  readonly rubricReviewer: RubricReviewer;
  readonly taskReviewer: RubricReviewer;
} {
  const tutorAI: TutorAI = {
    outline(input, options) {
      return getActive().tutorAI.outline(input, options);
    },
    explain(input, options) {
      return getActive().tutorAI.explain(input, options);
    },
    chat(input, options) {
      return getActive().tutorAI.chat(input, options);
    },
    defineCheck(input, options) {
      return getActive().tutorAI.defineCheck(input, options);
    },
    defineTask(input, options) {
      return getActive().tutorAI.defineTask(input, options);
    },
    example(input, options) {
      return getActive().tutorAI.example(input, options);
    },
    focusLesson(input, options) {
      return getActive().tutorAI.focusLesson(input, options);
    },
    taskFocusLesson(input, options) {
      return getActive().tutorAI.taskFocusLesson(input, options);
    },
    glossary(input, options) {
      return getActive().tutorAI.glossary(input, options);
    },
    jobAnalyze(input, options) {
      return getActive().tutorAI.jobAnalyze(input, options);
    },
  };

  const rubricReviewer: RubricReviewer = {
    review(input, options) {
      return getActive().rubricReviewer.review(input, options);
    },
  };

  const taskReviewer: RubricReviewer = {
    review(input, options) {
      return getActive().taskReviewer.review(input, options);
    },
  };

  return { tutorAI, rubricReviewer, taskReviewer };
}
