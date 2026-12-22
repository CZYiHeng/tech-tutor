import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTaskRubricReviewer,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import type { ReviewRequest } from "../../src/shared/index.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import { makeReviewResult } from "./fake-rubric-reviewer.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const criteria = ["说明方案目标与边界", "说明关键取舍及理由"];
const reviewInput: ReviewRequest = {
  criteria,
  referencePoints: ["明确目标与边界", "比较方案并解释取舍"],
  submission: { type: "document", content: "我的设计文档第一版。" },
  context: JSON.stringify({ task: { title: "设计一个方案" } }),
};

describe("TaskRubricReviewer", () => {
  it("returns rubric feedback with task prompt metadata", async () => {
    const expected = makeReviewResult(criteria);
    const runner = new FakeModelRunner({
      generate: async () => `说明文字\n\`\`\`json\n${JSON.stringify(expected)}\n\`\`\``,
    });
    const useCases = new InMemoryAiUseCaseRegistry();
    const reviewer = createTaskRubricReviewer({
      modelRunner: runner,
      prompts,
      useCases,
    });
    const controller = new AbortController();

    const result = await reviewer.review(reviewInput, {
      signal: controller.signal,
    });

    expect(result.review).toEqual(expected);
    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "task.review",
      promptVersion: "1",
    });
    expect(useCases.get("task.review", "1")?.prompt).toEqual({
      id: "task.review",
      version: "1",
    });
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.generateCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.generateCalls[0]?.messages ?? [];
    expect(messages[0]?.content).toContain("不是客观验证");
    expect(messages[0]?.content).toContain("learningPlan");
    expect(messages[1]?.content).toContain("我的设计文档第一版。");
    expect(messages[1]?.content).toContain("说明关键取舍及理由");
    expect(messages[1]?.content).toContain("明确目标与边界");
    expect(messages[1]?.content).toContain("设计一个方案");
  });

  it("rejects mismatched criteria", async () => {
    const altered = makeReviewResult(["被替换的标准"]);
    const runner = new FakeModelRunner({
      generate: async () => JSON.stringify(altered),
    });
    const reviewer = createTaskRubricReviewer({ modelRunner: runner, prompts });

    await expect(reviewer.review(reviewInput)).rejects.toMatchObject({
      name: "ModelError",
      code: "invalid_response",
    });
  });

  it("continues to accept a task review without a reference answer", async () => {
    const expected = makeReviewResult(criteria);
    const withoutAnswer = { ...expected };
    delete withoutAnswer.referenceAnswer;
    const runner = new FakeModelRunner({
      generate: async () => JSON.stringify(withoutAnswer),
    });
    const reviewer = createTaskRubricReviewer({ modelRunner: runner, prompts });

    const result = await reviewer.review(reviewInput);

    expect(result.review).toEqual(withoutAnswer);
  });
});
