import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  ModelError,
  createPromptRegistry,
  createTutorAI,
  type DefineCheckInput,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { makeCourse } from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const course = makeCourse();
const defineInput: DefineCheckInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
  explanation: "## 问题背景\n\n旧办法不够。",
};

const draft = {
  question: "在一个消息积压场景中，为什么只增加消费者数量不一定够？",
  criteria: ["说清旧办法的痛点", "说明 Kafka 的日志型持久化作用"],
  referencePoints: ["异步解耦", "日志持久化"],
};

describe("TutorAI.defineCheck", () => {
  it("returns a validated draft with generation metadata", async () => {
    const runner = new FakeModelRunner({
      generate: async () => `\`\`\`json\n${JSON.stringify(draft)}\n\`\`\``,
    });
    const useCases = new InMemoryAiUseCaseRegistry();
    const ai = createTutorAI({ modelRunner: runner, prompts, useCases });
    const controller = new AbortController();

    const result = await ai.defineCheck(defineInput, {
      signal: controller.signal,
    });

    expect(result.draft).toEqual(draft);
    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "check.define",
      promptVersion: "1",
    });
    expect(useCases.get("check.define", "1")?.prompt).toEqual({
      id: "check.define",
      version: "1",
    });
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.generateCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.generateCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("自检设计导师");
    expect(messages[1]?.content).toContain("旧办法不够。");
    expect(messages[1]?.content).toContain("problem title");
    expect(messages[1]?.content).toContain("Kafka");
  });

  it("rejects a malformed draft with model_invalid_response", async () => {
    const runner = new FakeModelRunner({
      generate: async () =>
        JSON.stringify({
          question: "缺少标准",
          criteria: [],
          referencePoints: [],
        }),
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });

    await expect(ai.defineCheck(defineInput)).rejects.toMatchObject({
      name: "ModelError",
      code: "invalid_response",
    });
  });
});
