import type { AppConfig } from "../../src/server/config.js";
import { createUnavailableRubricReviewer } from "../../src/server/ai/rubric-reviewer.js";
import { createUnavailableTutorAI } from "../../src/server/ai/tutor-ai.js";
import type { ModelSettingsService } from "../../src/server/services/model-settings-service.js";
import type { ModelSettingsView } from "../../src/shared/index.js";

/**
 * createApp 的轻量测试替身：只提供健康检查需要的状态。
 * 设置接口与运行时切换在专门的 model-settings 测试中使用真实服务。
 */
export function makeTestModelSettings(
  config: AppConfig,
): ModelSettingsService {
  const model = config.model;
  const view: ModelSettingsView = {
    configured: model.configured,
    baseUrl: model.baseUrl,
    model: model.model,
    hasApiKey: model.apiKey !== null,
    source:
      model.baseUrl !== null || model.model !== null || model.apiKey !== null
        ? "env"
        : "none",
    hasSavedConfig: false,
    warning: null,
  };
  const unused = async (): Promise<never> => {
    throw new Error("model settings mutation should not be called in this test");
  };

  return {
    tutorAI: createUnavailableTutorAI(),
    rubricReviewer: createUnavailableRubricReviewer(),
    taskReviewer: createUnavailableRubricReviewer(),
    status: () => view,
    update: unused,
    removeSavedConfig: unused,
    testConnection: unused,
  };
}
