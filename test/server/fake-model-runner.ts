import {
  ModelError,
  type ChatMessage,
  type GenerateOptions,
  type ModelRunner,
  type StreamOptions,
} from "../../src/server/ai/index.js";

export interface FakeModelRunnerHandlers {
  generate?: (messages: readonly ChatMessage[], options?: GenerateOptions) => Promise<string>;
  stream?: (
    messages: readonly ChatMessage[],
    options?: StreamOptions,
  ) => AsyncIterable<string>;
}

/**
 * 测试用假 ModelRunner：服务测试不经过 AI SDK，也不访问网络。
 */
export class FakeModelRunner implements ModelRunner {
  readonly modelId = "fake-model";
  readonly generateCalls: Array<{
    readonly messages: readonly ChatMessage[];
    readonly options?: GenerateOptions;
  }> = [];
  readonly streamCalls: Array<{
    readonly messages: readonly ChatMessage[];
    readonly options?: StreamOptions;
  }> = [];

  constructor(private readonly handlers: FakeModelRunnerHandlers = {}) {}

  async generate(
    messages: readonly ChatMessage[],
    options?: GenerateOptions,
  ): Promise<string> {
    this.generateCalls.push({ messages, options });
    if (options?.signal?.aborted) {
      throw new ModelError("aborted", "模型请求已取消。");
    }
    if (this.handlers.generate) return this.handlers.generate(messages, options);
    return "fake response";
  }

  async *stream(
    messages: readonly ChatMessage[],
    options?: StreamOptions,
  ): AsyncIterable<string> {
    this.streamCalls.push({ messages, options });
    if (options?.signal?.aborted) {
      throw new ModelError("aborted", "模型请求已取消。");
    }
    if (this.handlers.stream) {
      yield* this.handlers.stream(messages, options);
      return;
    }
    yield "fake ";
    yield "response";
  }
}
