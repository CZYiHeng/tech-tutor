import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTutorAI,
  type DefineTaskInput,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { makeCourse } from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const course = makeCourse();
const defineInput: DefineTaskInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
  explanation: "## 问题背景\n\n旧办法不够。",
};

const draft = {
  title: "设计消息积压处理方案",
  goal: "为高峰期消息积压设计处理方案。",
  deliverable: "包含目标、方案比较和取舍的设计文档。",
  constraints: ["不要运行代码", "至少比较一个替代方案"],
  hints: ["先列出目标与限制"],
  criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
  referencePoints: ["明确目标与边界", "比较方案并解释取舍"],
};

describe("TutorAI.defineTask", () => {
  it("returns a validated task draft with generation metadata", async () => {
    const runner = new FakeModelRunner({
      generate: async () => `\`\`\`json\n${JSON.stringify(draft)}\n\`\`\``,
    });
    const useCases = new InMemoryAiUseCaseRegistry();
    const ai = createTutorAI({ modelRunner: runner, prompts, useCases });
    const controller = new AbortController();

    const result = await ai.defineTask(defineInput, {
      signal: controller.signal,
    });

    expect(result.draft).toEqual(draft);
    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "task.define",
      promptVersion: "1",
    });
    expect(useCases.get("task.define", "1")?.prompt).toEqual({
      id: "task.define",
      version: "1",
    });
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.generateCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.generateCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("设计文档任务");
    expect(messages[1]?.content).toContain("旧办法不够。");
    expect(messages[1]?.content).toContain("problem title");
    expect(messages[1]?.content).toContain("Kafka");
  });

  it("rejects a malformed draft with model_invalid_response", async () => {
    const runner = new FakeModelRunner({
      generate: async () =>
        JSON.stringify({
          title: "缺少字段",
          criteria: [],
        }),
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });

    await expect(ai.defineTask(defineInput)).rejects.toMatchObject({
      name: "ModelError",
      code: "invalid_response",
    });
  });
});
