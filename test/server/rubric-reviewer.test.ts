import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createRubricReviewer,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import type { ReviewRequest } from "../../src/shared/index.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import { makeReviewResult } from "./fake-rubric-reviewer.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const criteria = ["说清旧办法的痛点", "说明 Kafka 的作用"];
const reviewInput: ReviewRequest = {
  criteria,
  referencePoints: ["异步解耦", "日志持久化"],
  submission: { type: "text", content: "因为旧办法无法削峰，Kafka 用日志持久化缓解。" },
  context: "为什么消息积压时 Kafka 有用？",
};

describe("RubricReviewer", () => {
  it("returns rubric feedback with criteria preserved and prompt metadata", async () => {
    const expected = makeReviewResult(criteria);
    const runner = new FakeModelRunner({
      generate: async () =>
        `说明文字\n\`\`\`json\n${JSON.stringify(expected)}\n\`\`\``,
    });
    const useCases = new InMemoryAiUseCaseRegistry();
    const reviewer = createRubricReviewer({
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
      promptId: "check.review",
      promptVersion: "3",
    });
    expect(useCases.get("check.review", "3")?.prompt).toEqual({
      id: "check.review",
      version: "3",
    });
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.generateCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.generateCalls[0]?.messages ?? [];
    expect(messages[0]?.content).toContain("不是客观验证");
    expect(messages[0]?.content).toContain("learningPlan");
    expect(messages[0]?.content).toContain("referenceAnswer");
    expect(messages[0]?.content).toContain("参考作答");
    expect(messages[0]?.content).toContain("延伸计划");
    expect(messages[0]?.content).toContain("补强计划");
    expect(messages[1]?.content).toContain("因为旧办法无法削峰");
    expect(messages[1]?.content).toContain("异步解耦");
    expect(messages[1]?.content).toContain("为什么消息积压时 Kafka 有用？");
    expect(messages[1]?.content).toContain("说清旧办法的痛点");
  });

  it("rejects a review that changes the provided criteria", async () => {
    const altered = makeReviewResult(criteria, {
      criteria: criteria.map((criterion, index) => ({
        criterion: index === 0 ? "被答案替换的标准" : criterion,
        result: "met",
        evidence: "答案写了相关内容。",
        comment: "符合被替换后的标准。",
        learningPlan: "补齐这条标准后再尝试一次。",
      })),
    });
    const runner = new FakeModelRunner({
      generate: async () => JSON.stringify(altered),
    });
    const reviewer = createRubricReviewer({ modelRunner: runner, prompts });

    await expect(reviewer.review(reviewInput)).rejects.toMatchObject({
      name: "ModelError",
      code: "invalid_response",
    });
  });

  it("rejects malformed review JSON", async () => {
    const runner = new FakeModelRunner({
      generate: async () => "这不是 JSON",
    });
    const reviewer = createRubricReviewer({ modelRunner: runner, prompts });

    await expect(reviewer.review(reviewInput)).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("rejects a review without the per-criterion learning plan", async () => {
    const expected = makeReviewResult(criteria, {
      criteria: criteria.map((criterion) => ({
        criterion,
        result: "met",
        evidence: "答案覆盖了标准。",
        comment: "满足标准。",
      })),
    });
    const runner = new FakeModelRunner({
      generate: async () => JSON.stringify(expected),
    });
    const reviewer = createRubricReviewer({ modelRunner: runner, prompts });

    await expect(reviewer.review(reviewInput)).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("rejects a self-check review without a reference answer", async () => {
    const expected = makeReviewResult(criteria);
    const withoutAnswer = { ...expected };
    delete withoutAnswer.referenceAnswer;
    const runner = new FakeModelRunner({
      generate: async () => JSON.stringify(withoutAnswer),
    });
    const reviewer = createRubricReviewer({ modelRunner: runner, prompts });

    await expect(reviewer.review(reviewInput)).rejects.toMatchObject({
      code: "invalid_response",
    });
  });
});
