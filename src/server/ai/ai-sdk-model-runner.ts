import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  APICallError,
  LoadAPIKeyError,
  RetryError,
  generateText,
  streamText,
  type LanguageModel,
  type ModelMessage as SdkModelMessage,
} from "ai";
import type { AppConfig } from "../config.js";
import { MODEL_NOT_CONFIGURED_MESSAGE } from "../../shared/index.js";
import {
  ModelError,
  type ChatMessage,
  type GenerateOptions,
  type ModelRunner,
  type StreamOptions,
} from "./model-runner.js";

const DEFAULT_GENERATE_TIMEOUT_MS = 120_000;
const DEFAULT_STREAM_TOTAL_TIMEOUT_MS = 300_000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 90_000;

export interface ModelRunnerTimeouts {
  readonly generateTimeoutMs?: number;
  readonly streamTotalTimeoutMs?: number;
  readonly streamIdleTimeoutMs?: number;
}

export interface SdkModelRunnerOptions extends ModelRunnerTimeouts {
  readonly model: LanguageModel;
  readonly modelId: string;
}

function errorName(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "name" in error) {
    const name = (error as { name?: unknown }).name;
    return typeof name === "string" ? name : undefined;
  }
  return undefined;
}

/**
 * 把 AI SDK、HTTP 和网络错误归一化为自己的错误代码。
 * 不把供应商响应正文、请求体或 API Key 放进错误消息。
 */
export function normalizeModelError(error: unknown, signal?: AbortSignal): ModelError {
  if (error instanceof ModelError) return error;

  if (signal?.aborted) {
    return new ModelError("aborted", "模型请求已取消。", { cause: error });
  }

  const name = errorName(error);
  if (name === "TimeoutError") {
    return new ModelError("timeout", "模型请求超时。", { cause: error });
  }

  if (RetryError.isInstance(error)) {
    const lastError = error.errors[error.errors.length - 1];
    if (lastError !== undefined) {
      return normalizeModelError(lastError, signal);
    }
    return new ModelError("provider", "模型服务调用失败。", { cause: error });
  }

  if (name === "AbortError" || name === "ResponseAborted") {
    return new ModelError("aborted", "模型请求已中止。", { cause: error });
  }

  if (APICallError.isInstance(error)) {
    const statusCode = error.statusCode;
    if (statusCode === 401 || statusCode === 403) {
      return new ModelError("auth", "模型鉴权失败，请检查 API Key。", {
        cause: error,
        statusCode,
      });
    }
    if (statusCode === 429) {
      return new ModelError("rate_limit", "模型请求过于频繁，请稍后重试。", {
        cause: error,
        statusCode,
      });
    }
    if (statusCode === 408) {
      return new ModelError("timeout", "模型请求超时。", { cause: error, statusCode });
    }
    if (statusCode === undefined) {
      return new ModelError("network", "无法连接模型服务。", { cause: error });
    }
    return new ModelError("provider", "模型服务返回错误。", { cause: error, statusCode });
  }

  if (LoadAPIKeyError.isInstance(error)) {
    return new ModelError("auth", "模型鉴权失败，请检查 API Key。", { cause: error });
  }

  if (error instanceof TypeError) {
    return new ModelError("network", "无法连接模型服务。", { cause: error });
  }

  return new ModelError("provider", "模型服务调用失败。", { cause: error });
}

function prepareMessages(messages: readonly ChatMessage[]): {
  readonly instructions: string | undefined;
  readonly messages: SdkModelMessage[];
} {
  if (messages.length === 0) {
    throw new ModelError("invalid_request", "模型调用至少需要一条消息。");
  }

  const systemParts: string[] = [];
  const sdkMessages: SdkModelMessage[] = [];

  for (const message of messages) {
    if (typeof message.content !== "string" || message.content.trim().length === 0) {
      throw new ModelError("invalid_request", "模型消息内容不能为空。");
    }

    if (message.role === "system") {
      systemParts.push(message.content);
    } else if (message.role === "user") {
      sdkMessages.push({ role: "user", content: message.content });
    } else if (message.role === "assistant") {
      sdkMessages.push({ role: "assistant", content: message.content });
    } else {
      throw new ModelError("invalid_request", "模型消息角色无效。");
    }
  }

  if (sdkMessages.length === 0) {
    throw new ModelError("invalid_request", "模型调用至少需要一条非系统消息。");
  }

  return {
    instructions: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    messages: sdkMessages,
  };
}

export class SdkModelRunner implements ModelRunner {
  readonly modelId: string;
  private readonly model: LanguageModel;
  private readonly generateTimeoutMs: number;
  private readonly streamTotalTimeoutMs: number;
  private readonly streamIdleTimeoutMs: number;

  constructor(options: SdkModelRunnerOptions) {
    this.model = options.model;
    this.modelId = options.modelId;
    this.generateTimeoutMs = options.generateTimeoutMs ?? DEFAULT_GENERATE_TIMEOUT_MS;
    this.streamTotalTimeoutMs = options.streamTotalTimeoutMs ?? DEFAULT_STREAM_TOTAL_TIMEOUT_MS;
    this.streamIdleTimeoutMs = options.streamIdleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  }

  async generate(
    messages: readonly ChatMessage[],
    options: GenerateOptions = {},
  ): Promise<string> {
    if (options.signal?.aborted) {
      throw new ModelError("aborted", "模型请求已取消。");
    }

    const prepared = prepareMessages(messages);

    try {
      const result = await generateText({
        model: this.model,
        messages: prepared.messages,
        ...(prepared.instructions === undefined ? {} : { instructions: prepared.instructions }),
        abortSignal: options.signal,
        timeout: options.timeoutMs ?? this.generateTimeoutMs,
        maxRetries: 0,
        ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
        ...(options.maxOutputTokens === undefined
          ? {}
          : { maxOutputTokens: options.maxOutputTokens }),
      });
      return result.text;
    } catch (error) {
      throw normalizeModelError(error, options.signal);
    }
  }

  async *stream(
    messages: readonly ChatMessage[],
    options: StreamOptions = {},
  ): AsyncIterable<string> {
    if (options.signal?.aborted) {
      throw new ModelError("aborted", "模型请求已取消。");
    }

    const prepared = prepareMessages(messages);

    try {
      const result = streamText({
        model: this.model,
        messages: prepared.messages,
        ...(prepared.instructions === undefined ? {} : { instructions: prepared.instructions }),
        abortSignal: options.signal,
        timeout: {
          totalMs: options.timeoutMs ?? this.streamTotalTimeoutMs,
          firstChunkMs: options.idleTimeoutMs ?? this.streamIdleTimeoutMs,
          chunkMs: options.idleTimeoutMs ?? this.streamIdleTimeoutMs,
        },
        maxRetries: 0,
        // 流中的错误由 result.stream 的 error 部分处理；避免 SDK 默认打印原始错误。
        onError: () => undefined,
        ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
        ...(options.maxOutputTokens === undefined
          ? {}
          : { maxOutputTokens: options.maxOutputTokens }),
      });

      for await (const part of result.stream) {
        if (part.type === "text-delta") {
          yield part.text;
        } else if (part.type === "error") {
          throw normalizeModelError(part.error, options.signal);
        } else if (part.type === "abort") {
          throw options.signal?.aborted
            ? new ModelError("aborted", "模型请求已取消。")
            : new ModelError("timeout", "模型请求超时。");
        }
      }
    } catch (error) {
      throw normalizeModelError(error, options.signal);
    }
  }
}

/**
 * 根据现有的模型配置创建真实模型调用实现。未配置时抛出明确错误，
 * 让应用仍可启动并在需要生成时提示用户。
 */
export function createModelRunnerFromConfig(
  config: AppConfig["model"],
  timeouts: ModelRunnerTimeouts = {},
): ModelRunner {
  if (!config.configured || config.baseUrl === null || config.model === null) {
    throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
  }

  const provider = createOpenAICompatible({
    name: "tech-tutor",
    baseURL: config.baseUrl,
    ...(config.apiKey === null ? {} : { apiKey: config.apiKey }),
  });

  return new SdkModelRunner({
    model: provider.chatModel(config.model),
    modelId: config.model,
    ...timeouts,
  });
}
