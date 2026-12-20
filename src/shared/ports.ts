import type { ZodType } from "zod";
import type { GenerationMeta } from "./course.js";
import type { ReviewRequest, ReviewResult, Submission } from "./learning.js";

/**
 * AI 用例的稳定描述：新增用例是新增实现，不改变已有用例和服务流程。
 * 具体的提示词、上下文和模型调用由 AI 层实现。
 */
export interface AiUseCase<TInput, TOutput> {
  readonly id: string;
  readonly version: string;
  readonly inputSchema: ZodType<TInput>;
  readonly outputSchema: ZodType<TOutput>;
}

export interface ActivityRegistryEntry {
  readonly type: string;
}

/**
 * 活动类型注册表的最小接口。后端的事件校验/投影、前端的事件渲染都可以按此实现；
 * v1 的判别联合是当前事件集合的强类型来源，后续新增类型通过注册和联合扩展接入。
 */
export interface ActivityRegistry<TDefinition extends ActivityRegistryEntry> {
  register(definition: TDefinition): void;
  get(type: string): TDefinition | undefined;
  list(): readonly TDefinition[];
}

export interface RubricReviewOutcome {
  readonly review: ReviewResult;
  readonly meta: GenerationMeta;
}

/**
 * v1 的 AI 自检评审实现它；阶段 2 的设计文档任务评审复用同一端口。
 * 这不是客观验证。
 */
export interface RubricReviewer {
  review(
    input: ReviewRequest,
    options?: { readonly signal?: AbortSignal },
  ): Promise<RubricReviewOutcome>;
}

export interface VerificationInput {
  readonly submission: Submission;
  readonly criteria: readonly string[];
  readonly context?: string;
}

export interface VerificationResult {
  readonly status: "verified" | "failed" | "inconclusive";
  readonly evidence: string;
}

/**
 * 只预留接口：v1 不实现客观验证，阶段 3 再接入测试/标准答案等方式。
 */
export interface VerificationStrategy {
  verify(
    input: VerificationInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<VerificationResult>;
}
