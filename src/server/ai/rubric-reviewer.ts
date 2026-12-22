import { z, type ZodType } from "zod";
import { MODEL_NOT_CONFIGURED_MESSAGE } from "../../shared/index.js";
import {
  checkReviewResultSchema,
  reviewRequestSchema,
  reviewResultWithPlanSchema,
  type CheckReviewResult,
  type ReviewRequest,
  type ReviewResult,
  type ReviewResultWithPlan,
  type RubricReviewer,
  type RubricReviewOutcome,
} from "../../shared/index.js";
import { reviewCriteriaMatch } from "../review-rules.js";
import { extractJsonObject } from "./json.js";
import { ModelError, type ModelRunner } from "./model-runner.js";
import {
  effectivePromptRef,
  type PromptRegistry,
  type PromptVersionRef,
  requirePromptFile,
} from "./prompt-registry.js";
import {
  createGenerationMeta,
  type AiUseCaseRegistry,
  type PromptBackedAiUseCase,
} from "./use-case-registry.js";

export const CHECK_REVIEW_PROMPT: PromptVersionRef = {
  id: "check.review",
  version: "3",
};

export const TASK_REVIEW_PROMPT: PromptVersionRef = {
  id: "task.review",
  version: "1",
};

// 评审服务传入的 ReviewRequest 已经带有完整参考要点；这里把 shared 的默认值输入归一化。
const reviewInputSchema = reviewRequestSchema.extend({
  referencePoints: z.array(z.string().trim().min(1).max(500)).max(20),
});

export const checkReviewUseCase: PromptBackedAiUseCase<
  ReviewRequest,
  CheckReviewResult
> = {
  id: "check.review",
  version: "3",
  prompt: CHECK_REVIEW_PROMPT,
  inputSchema: reviewInputSchema,
  outputSchema: checkReviewResultSchema,
};

export const taskReviewUseCase: PromptBackedAiUseCase<
  ReviewRequest,
  ReviewResultWithPlan
> = {
  id: "task.review",
  version: "1",
  prompt: TASK_REVIEW_PROMPT,
  inputSchema: reviewInputSchema,
  outputSchema: reviewResultWithPlanSchema,
};

export interface RubricReviewerOptions {
  readonly modelRunner: ModelRunner;
  readonly prompts: PromptRegistry;
  readonly useCases?: AiUseCaseRegistry;
}

function buildCheckReviewInputMessage(input: ReviewRequest): string {
  return [
    "请根据以下自检材料给出逐条反馈和参考作答。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        question: input.context ?? "",
        criteria: input.criteria,
        referencePoints: input.referencePoints,
        submission: input.submission,
      },
      null,
      2,
    ),
    "",
    "只输出系统规则规定的 JSON 对象。",
  ].join("\n");
}

function buildTaskReviewInputMessage(input: ReviewRequest): string {
  return [
    "请根据以下设计文档任务材料给出逐条反馈。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        task: input.context ?? "",
        criteria: input.criteria,
        referencePoints: input.referencePoints,
        submission: input.submission,
      },
      null,
      2,
    ),
    "",
    "只输出系统规则规定的 JSON 对象。",
  ].join("\n");
}

function invalidReview(message: string): ModelError {
  return new ModelError("invalid_response", message);
}

function parseReviewResult<TResult>(
  raw: string,
  schema: ZodType<TResult>,
  invalidMessage: string,
): TResult {
  const jsonText = extractJsonObject(raw);
  if (jsonText === null) throw invalidReview(invalidMessage);

  let json: unknown;
  try {
    json = JSON.parse(jsonText);
  } catch {
    throw invalidReview(invalidMessage);
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) throw invalidReview(invalidMessage);
  return parsed.data;
}

export function createUnavailableRubricReviewer(): RubricReviewer {
  return {
    async review() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
  };
}

interface ConfiguredReviewerOptions<TOutput extends ReviewResult>
  extends RubricReviewerOptions {
  readonly promptRef: PromptVersionRef;
  readonly useCase: PromptBackedAiUseCase<ReviewRequest, TOutput>;
  readonly buildInputMessage: (input: ReviewRequest) => string;
  readonly invalidMessage: string;
}

function createConfiguredRubricReviewer<TOutput extends ReviewResult>({
  modelRunner,
  prompts,
  useCases,
  promptRef,
  useCase,
  buildInputMessage,
  invalidMessage,
}: ConfiguredReviewerOptions<TOutput>): RubricReviewer {
  const initialPrompt = prompts.get(promptRef);
  requirePromptFile(initialPrompt, "system.md");

  useCases?.register(useCase);

  return {
    async review(
      input,
      options = {},
    ): Promise<RubricReviewOutcome> {
      const validatedInput = useCase.inputSchema.parse(input);
      const loadedPrompt = prompts.get(promptRef);
      const system = requirePromptFile(loadedPrompt, "system.md");
      const meta = createGenerationMeta(
        modelRunner.modelId,
        effectivePromptRef(loadedPrompt),
      );
      const raw = await modelRunner.generate(
        [
          { role: "system", content: system },
          { role: "user", content: buildInputMessage(validatedInput) },
        ],
        { signal: options.signal },
      );

      const review = parseReviewResult(
        raw,
        useCase.outputSchema,
        invalidMessage,
      );
      if (!reviewCriteriaMatch(review, validatedInput.criteria)) {
        throw invalidReview(invalidMessage);
      }
      return { review, meta };
    },
  };
}

/**
 * AI 评分标准评审实现：按公开标准给出逐条反馈，不进行客观验证。
 */
export function createRubricReviewer(
  options: RubricReviewerOptions,
): RubricReviewer {
  return createConfiguredRubricReviewer({
    ...options,
    promptRef: CHECK_REVIEW_PROMPT,
    useCase: checkReviewUseCase,
    buildInputMessage: buildCheckReviewInputMessage,
    invalidMessage: "模型返回的评审结果不符合要求。",
  });
}

/**
 * 设计文档任务评审：复用同一评审端口和结果结构，使用独立提示词。
 */
export function createTaskRubricReviewer(
  options: RubricReviewerOptions,
): RubricReviewer {
  return createConfiguredRubricReviewer({
    ...options,
    promptRef: TASK_REVIEW_PROMPT,
    useCase: taskReviewUseCase,
    buildInputMessage: buildTaskReviewInputMessage,
    invalidMessage: "模型返回的任务评审结果不符合要求。",
  });
}
