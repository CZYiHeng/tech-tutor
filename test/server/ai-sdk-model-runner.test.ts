import { APICallError, RetryError } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import {
  ModelError,
  SdkModelRunner,
  createModelRunnerFromConfig,
  normalizeModelError,
} from "../../src/server/ai/index.js";
import { loadConfig } from "../../src/server/config.js";

const messages = [
  { role: "system" as const, content: "系统规则" },
  { role: "user" as const, content: "用户问题" },
];

const usage = {
  inputTokens: { total: 3, noCache: 3, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 2, text: 2, reasoning: 0 },
};

function streamFrom(parts: unknown[]): ReadableStream {
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
}

async function collect(iterable: AsyncIterable<string>): Promise<string[]> {
  const chunks: string[] = [];
  for await (const chunk of iterable) chunks.push(chunk);
  return chunks;
}

function apiError(statusCode?: number): APICallError {
  return new APICallError({
    message: "test provider error",
    url: "https://provider.example.com/v1/chat/completions",
    requestBodyValues: {},
    statusCode,
    isRetryable: false,
  });
}

describe("SdkModelRunner", () => {
  it("normalizes API errors into stable codes", () => {
    expect(normalizeModelError(apiError(401)).code).toBe("auth");
    expect(normalizeModelError(apiError(403)).code).toBe("auth");
    expect(normalizeModelError(apiError(429)).code).toBe("rate_limit");
    expect(normalizeModelError(apiError(408)).code).toBe("timeout");
    expect(normalizeModelError(apiError(500)).code).toBe("provider");
    expect(normalizeModelError(apiError()).code).toBe("network");
    expect(normalizeModelError(new DOMException("timeout", "TimeoutError")).code).toBe(
      "timeout",
    );
    expect(normalizeModelError(new DOMException("aborted", "AbortError")).code).toBe(
      "aborted",
    );
    expect(normalizeModelError(new TypeError("fetch failed")).code).toBe("network");
    expect(normalizeModelError(new Error("unexpected")).code).toBe("provider");
  });

  it("unwraps retry errors to their last underlying error", () => {
    const retry = new RetryError({
      message: "retry failed",
      reason: "maxRetriesExceeded",
      errors: [apiError(429)],
    });
    expect(normalizeModelError(retry).code).toBe("rate_limit");
  });

  it("generates text and forwards model settings", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doGenerate: {
        content: [{ type: "text", text: "模型回答" }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      },
    });
    const runner = new SdkModelRunner({ model, modelId: "mock-model" });

    const text = await runner.generate(messages, {
      temperature: 0.3,
      maxOutputTokens: 256,
    });

    expect(text).toBe("模型回答");
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0]).toMatchObject({
      temperature: 0.3,
      maxOutputTokens: 256,
    });
  });

  it("streams text chunks", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doStream: {
        stream: streamFrom([
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: "你" },
          { type: "text-delta", id: "t1", delta: "好" },
          { type: "text-end", id: "t1" },
          { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
        ]) as ReadableStream,
      },
    });
    const runner = new SdkModelRunner({ model, modelId: "mock-model" });

    const chunks = await collect(runner.stream(messages));
    expect(chunks.join("")).toBe("你好");
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it("maps provider errors thrown during generation", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doGenerate: async () => {
        throw apiError(401);
      },
    });
    const runner = new SdkModelRunner({ model, modelId: "mock-model" });

    await expect(runner.generate(messages)).rejects.toMatchObject({ code: "auth" });
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it("maps stream error parts", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doStream: {
        stream: streamFrom([
          { type: "stream-start", warnings: [] },
          { type: "error", error: new Error("stream provider failure") },
          { type: "finish", finishReason: { unified: "error", raw: "error" }, usage },
        ]) as ReadableStream,
      },
    });
    const runner = new SdkModelRunner({ model, modelId: "mock-model" });

    await expect(collect(runner.stream(messages))).rejects.toMatchObject({
      code: "provider",
    });
  });

  it("rejects an already aborted signal without calling the model", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doGenerate: {
        content: [{ type: "text", text: "不应调用" }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      },
    });
    const runner = new SdkModelRunner({ model, modelId: "mock-model" });
    const controller = new AbortController();
    controller.abort();

    await expect(
      runner.generate(messages, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("rejects invalid messages before calling the model", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doGenerate: {
        content: [{ type: "text", text: "不应调用" }],
        finishReason: { unified: "stop", raw: "stop" },
        usage,
        warnings: [],
      },
    });
    const runner = new SdkModelRunner({ model, modelId: "mock-model" });

    await expect(runner.generate([])).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(
      runner.generate([{ role: "system", content: "只有系统消息" }]),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("applies the configured timeout", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doGenerate: ({ abortSignal }) =>
        new Promise((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("mock still running")), 1000);
          abortSignal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(abortSignal.reason ?? new DOMException("aborted", "AbortError"));
            },
            { once: true },
          );
        }),
    });
    const runner = new SdkModelRunner({
      model,
      modelId: "mock-model",
      generateTimeoutMs: 20,
    });

    await expect(runner.generate(messages)).rejects.toMatchObject({ code: "timeout" });
  });

  it("cancels an in-flight generation through the external signal", async () => {
    const model = new MockLanguageModelV3({
      modelId: "mock-model",
      doGenerate: ({ abortSignal }) =>
        new Promise((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("mock still running")), 1000);
          abortSignal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(abortSignal.reason ?? new DOMException("aborted", "AbortError"));
            },
            { once: true },
          );
        }),
    });
    const runner = new SdkModelRunner({ model, modelId: "mock-model" });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 10);

    await expect(
      runner.generate(messages, { signal: controller.signal, timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: "aborted" });
  });

  it("requires a configured model to create a real runner", () => {
    const unconfigured = loadConfig({});
    expect(() => createModelRunnerFromConfig(unconfigured.model)).toThrow(ModelError);

    const configured = loadConfig({
      TUTOR_BASE_URL: "https://provider.example.com/v1",
      TUTOR_MODEL: "demo-model",
    });
    const runner = createModelRunnerFromConfig(configured.model);
    expect(runner.modelId).toBe("demo-model");
  });
});
