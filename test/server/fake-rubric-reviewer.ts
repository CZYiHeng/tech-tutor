import type {
  ReviewRequest,
  ReviewResult,
  RubricReviewer,
  RubricReviewOutcome,
} from "../../src/shared/index.js";

export class FakeRubricReviewer implements RubricReviewer {
  readonly reviewCalls: Array<{
    readonly input: ReviewRequest;
    readonly signal?: AbortSignal;
  }> = [];

  constructor(
    private readonly handler?: (
      input: ReviewRequest,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<RubricReviewOutcome>,
  ) {}

  async review(
    input: ReviewRequest,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<RubricReviewOutcome> {
    this.reviewCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.handler) {
      throw new Error("FakeRubricReviewer handler is not configured");
    }
    return this.handler(input, options);
  }
}

export function makeReviewResult(
  criteria: readonly string[],
  overrides: Partial<ReviewResult> = {},
): ReviewResult {
  return {
    overall: "correct",
    criteria: criteria.map((criterion) => ({
      criterion,
      result: "met",
      evidence: `用户答案覆盖了“${criterion}”的要求。`,
      comment: "答案与该标准一致。",
      learningPlan: `围绕“${criterion}”再做一个迁移练习，并检查结论的适用边界。`,
    })),
    feedback: "答案覆盖了全部标准。",
    nextStep: "继续巩固并尝试更复杂的场景。",
    referenceAnswer:
      "一份完整的参考作答会直接说明题目要求的关键点：先给出结论，再解释原因和机制，最后说明适用条件或边界。",
    ...overrides,
  };
}
