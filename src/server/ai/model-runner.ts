export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  readonly role: ChatRole;
  readonly content: string;
}

export interface GenerateOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
}

export interface StreamOptions extends GenerateOptions {
  readonly idleTimeoutMs?: number;
}

export type ModelErrorCode =
  | "not_configured"
  | "invalid_request"
  | "auth"
  | "rate_limit"
  | "timeout"
  | "aborted"
  | "network"
  | "provider"
  | "invalid_response";

export class ModelError extends Error {
  readonly code: ModelErrorCode;
  readonly statusCode?: number;

  constructor(
    code: ModelErrorCode,
    message: string,
    options?: { readonly cause?: unknown; readonly statusCode?: number },
  ) {
    super(message, options && "cause" in options ? { cause: options.cause } : undefined);
    this.name = "ModelError";
    this.code = code;
    this.statusCode = options?.statusCode;
  }
}

/**
 * 自有模型调用端口。AI 层只依赖它，不直接依赖 AI SDK 或某个供应商。
 */
export interface ModelRunner {
  readonly modelId: string;

  generate(
    messages: readonly ChatMessage[],
    options?: GenerateOptions,
  ): Promise<string>;

  stream(
    messages: readonly ChatMessage[],
    options?: StreamOptions,
  ): AsyncIterable<string>;
}
