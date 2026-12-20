import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createUnavailableRubricReviewer,
  type ActiveModelRuntime,
  type ModelRuntimeFactory,
} from "../../src/server/ai/index.js";
import { ModelError } from "../../src/server/ai/model-runner.js";
import type { AppConfig } from "../../src/server/config.js";
import {
  createFileModelSettingsStore,
  type ModelSettingsReadResult,
  type ModelSettingsStore,
  type StoredModelSettings,
} from "../../src/server/settings/index.js";
import { createModelSettingsService } from "../../src/server/services/model-settings-service.js";
import { ServiceError } from "../../src/server/services/errors.js";
import type { CreateCourseInput } from "../../src/shared/index.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import { FakeTutorAI, makeOutlineResult } from "./fake-tutor-ai.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function modelConfig(overrides: Partial<AppConfig["model"]> = {}): AppConfig["model"] {
  return {
    baseUrl: "https://api.example.com/v1",
    apiKey: "env-key",
    model: "env-model",
    configured: true,
    ...overrides,
  };
}

function emptyEnv(): AppConfig["model"] {
  return {
    baseUrl: null,
    apiKey: null,
    model: null,
    configured: false,
  };
}

class MemorySettingsStore implements ModelSettingsStore {
  value: StoredModelSettings | null = null;
  readOverride: ModelSettingsReadResult | null = null;
  writeError: Error | null = null;

  async read(): Promise<ModelSettingsReadResult> {
    if (this.readOverride) return this.readOverride;
    return this.value === null
      ? { kind: "missing" }
      : { kind: "valid", settings: this.value };
  }

  async write(settings: StoredModelSettings): Promise<void> {
    if (this.writeError) throw this.writeError;
    this.value = settings;
  }

  async delete(): Promise<void> {
    this.value = null;
  }
}

function runtime(args: {
  readonly config: AppConfig["model"];
  readonly tutorAI: FakeTutorAI;
  readonly runner: FakeModelRunner | null;
}): ActiveModelRuntime {
  return {
    modelId: args.config.model,
    runner: args.runner,
    tutorAI: args.tutorAI,
    rubricReviewer: createUnavailableRubricReviewer(),
    taskReviewer: createUnavailableRubricReviewer(),
  };
}

function factory(
  make: (config: AppConfig["model"], index: number) => ActiveModelRuntime,
): ModelRuntimeFactory {
  let index = 0;
  return (config) => make(config, index++);
}

describe("createModelSettingsService", () => {
  it("falls back to .env and switches to UI settings immediately", async () => {
    const store = new MemorySettingsStore();
    const configurations: AppConfig["model"][] = [];
    const settings = await createModelSettingsService({
      envModel: modelConfig(),
      store,
      runtimeFactory: factory((config) => {
        configurations.push(config);
        return runtime({ config, tutorAI: new FakeTutorAI(), runner: null });
      }),
    });

    expect(settings.status()).toMatchObject({
      configured: true,
      source: "env",
      model: "env-model",
      hasSavedConfig: false,
      warning: null,
    });

    const updated = await settings.update({
      baseUrl: "https://new.example.com/v1/",
      model: "new-model",
      apiKey: "new-key",
    });

    expect(updated).toMatchObject({
      configured: true,
      baseUrl: "https://new.example.com/v1",
      model: "new-model",
      hasApiKey: true,
      source: "ui",
      hasSavedConfig: true,
      warning: null,
    });
    expect(store.value).toEqual({
      schemaVersion: 1,
      baseUrl: "https://new.example.com/v1",
      model: "new-model",
      apiKey: "new-key",
    });
    expect(configurations).toHaveLength(2);
    expect(configurations[1]?.model).toBe("new-model");

    const removed = await settings.removeSavedConfig();
    expect(removed).toMatchObject({
      configured: true,
      source: "env",
      model: "env-model",
      hasSavedConfig: false,
    });
    expect(store.value).toBeNull();
    expect(configurations).toHaveLength(3);
    expect(configurations[2]?.model).toBe("env-model");
  });

  it("restores saved settings when the service is recreated", async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-settings-"));
    tempDirs.push(dataDir);
    const store = createFileModelSettingsStore(dataDir);
    const makeFactory = (): ModelRuntimeFactory =>
      factory((config) =>
        runtime({ config, tutorAI: new FakeTutorAI(), runner: null }),
      );

    const first = await createModelSettingsService({
      envModel: emptyEnv(),
      store,
      runtimeFactory: makeFactory(),
    });
    await first.update({
      baseUrl: "https://saved.example.com/v1",
      model: "saved-model",
      apiKey: "saved-key",
    });

    const second = await createModelSettingsService({
      envModel: emptyEnv(),
      store,
      runtimeFactory: makeFactory(),
    });
    expect(second.status()).toMatchObject({
      configured: true,
      baseUrl: "https://saved.example.com/v1",
      model: "saved-model",
      hasApiKey: true,
      source: "ui",
      hasSavedConfig: true,
    });
  });

  it("keeps an existing key only when the address is unchanged", async () => {
    const store = new MemorySettingsStore();
    const settings = await createModelSettingsService({
      envModel: emptyEnv(),
      store,
      runtimeFactory: factory((config) =>
        runtime({ config, tutorAI: new FakeTutorAI(), runner: null }),
      ),
    });

    await settings.update({
      baseUrl: "https://api.example.com/v1",
      model: "first",
      apiKey: "key-one",
    });
    await settings.update({
      baseUrl: "https://api.example.com/v1/",
      model: "second",
    });
    expect(store.value?.apiKey).toBe("key-one");

    await expect(
      settings.update({
        baseUrl: "https://other.example.com/v1",
        model: "third",
      }),
    ).rejects.toMatchObject({
      code: "model_api_key_required",
    });
    expect(store.value?.baseUrl).toBe("https://api.example.com/v1");
    expect(store.value?.apiKey).toBe("key-one");

    await settings.update({
      baseUrl: "https://other.example.com/v1",
      model: "third",
      apiKey: null,
    });
    expect(store.value?.apiKey).toBeNull();

    await settings.update({
      baseUrl: "https://other.example.com/v1",
      model: "third",
      apiKey: "key-two",
    });
    expect(store.value?.apiKey).toBe("key-two");
  });

  it("carries the environment key into the first UI configuration", async () => {
    const store = new MemorySettingsStore();
    const settings = await createModelSettingsService({
      envModel: modelConfig(),
      store,
      runtimeFactory: factory((config) =>
        runtime({ config, tutorAI: new FakeTutorAI(), runner: null }),
      ),
    });

    await settings.update({
      baseUrl: "https://api.example.com/v1",
      model: "same-model",
    });

    expect(store.value?.apiKey).toBe("env-key");
  });

  it("falls back with a warning when the saved file is invalid", async () => {
    const store = new MemorySettingsStore();
    store.readOverride = { kind: "invalid" };
    const settings = await createModelSettingsService({
      envModel: emptyEnv(),
      store,
      runtimeFactory: factory((config) =>
        runtime({ config, tutorAI: new FakeTutorAI(), runner: null }),
      ),
    });

    expect(settings.status()).toMatchObject({
      configured: false,
      source: "none",
      hasSavedConfig: true,
    });
    expect(settings.status().warning).toContain("无法读取");

    const updated = await settings.update({
      baseUrl: "https://api.example.com/v1",
      model: "fixed",
    });
    expect(updated.warning).toBeNull();
    expect(updated.source).toBe("ui");
  });

  it("keeps the previous configuration when persistence fails", async () => {
    const store = new MemorySettingsStore();
    const settings = await createModelSettingsService({
      envModel: emptyEnv(),
      store,
      runtimeFactory: factory((config) =>
        runtime({ config, tutorAI: new FakeTutorAI(), runner: null }),
      ),
    });
    await settings.update({
      baseUrl: "https://api.example.com/v1",
      model: "stable",
      apiKey: "stable-key",
    });
    store.writeError = new Error("disk full");

    await expect(
      settings.update({
        baseUrl: "https://other.example.com/v1",
        model: "changed",
        apiKey: "changed-key",
      }),
    ).rejects.toBeInstanceOf(ServiceError);
    expect(settings.status()).toMatchObject({
      baseUrl: "https://api.example.com/v1",
      model: "stable",
    });
    expect(store.value?.model).toBe("stable");
  });

  it("tests the active runner and maps empty and missing configurations", async () => {
    let reply = "OK";
    const runner = new FakeModelRunner({
      generate: async () => reply,
    });
    const store = new MemorySettingsStore();
    const settings = await createModelSettingsService({
      envModel: emptyEnv(),
      store,
      runtimeFactory: factory((config) =>
        runtime({
          config,
          tutorAI: new FakeTutorAI(),
          runner: config.configured ? runner : null,
        }),
      ),
    });

    await expect(settings.testConnection()).rejects.toBeInstanceOf(ModelError);
    await settings.update({
      baseUrl: "https://api.example.com/v1",
      model: "demo",
    });
    await settings.testConnection();
    expect(runner.generateCalls).toHaveLength(1);

    reply = "";
    await expect(settings.testConnection()).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("keeps an in-flight call on the old runtime and uses the new one next time", async () => {
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const oldTutor = new FakeTutorAI(async () => {
      await gate;
      return makeOutlineResult();
    });
    const newTutor = new FakeTutorAI();

    const settings = await createModelSettingsService({
      envModel: modelConfig(),
      store: new MemorySettingsStore(),
      runtimeFactory: factory((config, index) =>
        runtime({
          config,
          tutorAI: index === 0 ? oldTutor : newTutor,
          runner: null,
        }),
      ),
    });
    const input: CreateCourseInput = {
      technology: "Kafka",
      profile: { level: "beginner", goal: "" },
    };

    const pending = settings.tutorAI.outline(input);
    await Promise.resolve();
    await settings.update({
      baseUrl: "https://next.example.com/v1",
      model: "next-model",
      apiKey: "next-key",
    });
    release?.();
    await pending;

    expect(oldTutor.outlineCalls).toHaveLength(1);
    expect(newTutor.outlineCalls).toHaveLength(0);
    await settings.tutorAI.outline(input);
    expect(newTutor.outlineCalls).toHaveLength(1);
  });
});
