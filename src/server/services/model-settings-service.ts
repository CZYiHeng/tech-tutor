import {
  MODEL_NOT_CONFIGURED_MESSAGE,
  modelSettingsUpdateSchema,
  type ModelSettingsSource,
  type ModelSettingsUpdate,
  type ModelSettingsView,
  type RubricReviewer,
} from "../../shared/index.js";
import type { AppConfig } from "../config.js";
import {
  createModelDelegates,
  type ActiveModelRuntime,
  type ModelRuntimeFactory,
} from "../ai/model-runtime.js";
import { ModelError } from "../ai/model-runner.js";
import type { TutorAI } from "../ai/tutor-ai.js";
import type {
  ModelSettingsStore,
  StoredModelSettings,
} from "../settings/model-settings-store.js";
import { ServiceError } from "./errors.js";

const MODEL_SETTINGS_READ_WARNING =
  "已保存的界面模型设置无法读取，已回退到 .env 或未配置状态。保存一次配置会覆盖该文件。";
const MODEL_SETTINGS_WRITE_ERROR = "写入模型设置失败，请检查数据目录权限。";

export interface ModelSettingsService {
  readonly tutorAI: TutorAI;
  readonly rubricReviewer: RubricReviewer;
  readonly taskReviewer: RubricReviewer;
  status(): ModelSettingsView;
  update(input: ModelSettingsUpdate): Promise<ModelSettingsView>;
  removeSavedConfig(): Promise<ModelSettingsView>;
  testConnection(options?: { readonly signal?: AbortSignal }): Promise<void>;
}

export interface ModelSettingsServiceOptions {
  readonly envModel: AppConfig["model"];
  readonly store: ModelSettingsStore;
  readonly runtimeFactory: ModelRuntimeFactory;
}

interface SettingsState {
  readonly effective: AppConfig["model"];
  readonly source: ModelSettingsSource;
  readonly hasSavedConfig: boolean;
  readonly warning: string | null;
}

function hasAnyEnvConfig(model: AppConfig["model"]): boolean {
  return (
    model.baseUrl !== null || model.model !== null || model.apiKey !== null
  );
}

function storedToConfig(settings: StoredModelSettings): AppConfig["model"] {
  return {
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    configured: true,
  };
}

function toView(state: SettingsState): ModelSettingsView {
  return {
    configured: state.effective.configured,
    baseUrl: state.effective.baseUrl,
    model: state.effective.model,
    hasApiKey: state.effective.apiKey !== null,
    source: state.source,
    hasSavedConfig: state.hasSavedConfig,
    warning: state.warning,
  };
}

function resolveApiKey(
  input: ModelSettingsUpdate,
  current: AppConfig["model"],
): string | null {
  if (input.apiKey === null) return null;
  if (input.apiKey !== undefined) return input.apiKey;

  const currentKey = current.apiKey;
  const baseUrlChanged = input.baseUrl !== current.baseUrl;
  if (currentKey !== null && baseUrlChanged) {
    throw new ServiceError(
      "model_api_key_required",
      "更换 API 地址后需要重新填写 API Key，或明确选择不使用 API Key。",
    );
  }
  return currentKey;
}

export async function createModelSettingsService({
  envModel,
  store,
  runtimeFactory,
}: ModelSettingsServiceOptions): Promise<ModelSettingsService> {
  const stored = await store.read();

  let state: SettingsState;
  if (stored.kind === "valid") {
    state = {
      effective: storedToConfig(stored.settings),
      source: "ui",
      hasSavedConfig: true,
      warning: null,
    };
  } else if (stored.kind === "invalid") {
    state = {
      effective: envModel,
      source: hasAnyEnvConfig(envModel) ? "env" : "none",
      hasSavedConfig: true,
      warning: MODEL_SETTINGS_READ_WARNING,
    };
  } else {
    state = {
      effective: envModel,
      source: hasAnyEnvConfig(envModel) ? "env" : "none",
      hasSavedConfig: false,
      warning: null,
    };
  }

  let active: ActiveModelRuntime = runtimeFactory(state.effective);
  const { tutorAI, rubricReviewer, taskReviewer } = createModelDelegates(
    () => active,
  );

  let mutationQueue: Promise<void> = Promise.resolve();
  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = mutationQueue.then(task, task);
    mutationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function status(): ModelSettingsView {
    return toView(state);
  }

  async function update(input: ModelSettingsUpdate): Promise<ModelSettingsView> {
    return serialize(async () => {
      const validated = modelSettingsUpdateSchema.parse(input);
      const apiKey = resolveApiKey(validated, state.effective);
      const nextConfig: AppConfig["model"] = {
        baseUrl: validated.baseUrl,
        apiKey,
        model: validated.model,
        configured: true,
      };
      const nextActive = runtimeFactory(nextConfig);
      const persisted: StoredModelSettings = {
        schemaVersion: 1,
        baseUrl: validated.baseUrl,
        model: validated.model,
        apiKey,
      };

      try {
        await store.write(persisted);
      } catch (error) {
        throw new ServiceError(
          "model_settings_write_failed",
          MODEL_SETTINGS_WRITE_ERROR,
          { cause: error },
        );
      }

      active = nextActive;
      state = {
        effective: nextConfig,
        source: "ui",
        hasSavedConfig: true,
        warning: null,
      };
      return status();
    });
  }

  async function removeSavedConfig(): Promise<ModelSettingsView> {
    return serialize(async () => {
      const nextActive = runtimeFactory(envModel);
      try {
        await store.delete();
      } catch (error) {
        throw new ServiceError(
          "model_settings_write_failed",
          MODEL_SETTINGS_WRITE_ERROR,
          { cause: error },
        );
      }

      active = nextActive;
      state = {
        effective: envModel,
        source: hasAnyEnvConfig(envModel) ? "env" : "none",
        hasSavedConfig: false,
        warning: null,
      };
      return status();
    });
  }

  async function testConnection(
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<void> {
    const runner = active.runner;
    if (runner === null) {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    }

    const reply = await runner.generate(
      [{ role: "user", content: "请只回复 OK。" }],
      {
        signal: options.signal,
        timeoutMs: 30_000,
        maxOutputTokens: 8,
        temperature: 0,
      },
    );
    if (reply.trim().length === 0) {
      throw new ModelError(
        "invalid_response",
        "模型返回了空响应，连接测试未通过。",
      );
    }
  }

  return {
    tutorAI,
    rubricReviewer,
    taskReviewer,
    status,
    update,
    removeSavedConfig,
    testConnection,
  };
}
