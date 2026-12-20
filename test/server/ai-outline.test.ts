import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  OutlineGenerationError,
  ModelError,
  createTutorAI,
  extractJsonObject,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { createPromptRegistry } from "../../src/server/ai/index.js";
import { UNIT_KINDS, type CreateCourseInput } from "../../src/shared/index.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const outlineInput: CreateCourseInput = {
  technology: "Kafka",
  profile: { level: "beginner", goal: "能判断何时使用" },
};

function makeOutlineObject(): Record<string, unknown> {
  return {
    title: "Kafka 入门",
    oneLine: "理解 Kafka 的定位和边界。",
    recognizedAs: "Apache Kafka（分布式事件流平台）",
    scope: "覆盖基本概念，不涉及运维调优。",
    assumptions: ["学习者了解消息队列的基本概念。"],
    confidence: "high",
    sections: UNIT_KINDS.map((kind) => ({
      kind,
      title: `${kind} 标题`,
      focus: `${kind} 的重点`,
    })),
  };
}

function queueRunner(responses: string[]): FakeModelRunner {
  const queue = [...responses];
  return new FakeModelRunner({
    generate: async () => {
      const response = queue.shift();
      if (response === undefined) throw new Error("unexpected model call");
      return response;
    },
  });
}

describe("TutorAI.outline", () => {
  it("registers the outline use case with its prompt reference", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("outline", "1")?.prompt).toEqual({
      id: "outline",
      version: "1",
    });
  });

  it("returns a validated outline with generation metadata", async () => {
    const runner = queueRunner([JSON.stringify(makeOutlineObject())]);
    const ai = createTutorAI({ modelRunner: runner, prompts });

    const result = await ai.outline(outlineInput);

    expect(result.outline).toEqual(makeOutlineObject());
    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "outline",
      promptVersion: "1",
    });
    expect(runner.generateCalls).toHaveLength(1);

    const call = runner.generateCalls[0];
    expect(call?.messages.map((message) => message.role)).toEqual(["system", "user"]);
    expect(call?.messages[0]?.content).toContain("TechTutor");
    expect(call?.messages[1]?.content).toContain("Kafka");
    expect(call?.messages[1]?.content).toContain("beginner");
    expect(call?.messages[1]?.content).toContain("能判断何时使用");
  });

  it("repairs once with specific validation errors", async () => {
    const invalidRaw = JSON.stringify({ title: "缺少字段" });
    const validRaw = `说明文字\n\`\`\`json\n${JSON.stringify(makeOutlineObject())}\n\`\`\``;
    const runner = queueRunner([invalidRaw, validRaw]);
    const ai = createTutorAI({ modelRunner: runner, prompts });

    const result = await ai.outline(outlineInput);

    expect(result.outline).toEqual(makeOutlineObject());
    expect(runner.generateCalls).toHaveLength(2);

    const repairMessages = runner.generateCalls[1]?.messages ?? [];
    expect(repairMessages[0]?.content).toContain("修正任务");
    expect(repairMessages[0]?.content).toContain("TechTutor");
    expect(
      repairMessages.some(
        (message) => message.role === "assistant" && message.content === invalidRaw,
      ),
    ).toBe(true);
    expect(repairMessages.at(-1)?.content).toContain("oneLine");
  });

  it("fails after one repair without a third call", async () => {
    const runner = queueRunner([
      "这不是 JSON",
      JSON.stringify({ title: "仍然不完整" }),
    ]);
    const ai = createTutorAI({ modelRunner: runner, prompts });

    const error = await ai.outline(outlineInput).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OutlineGenerationError);
    expect((error as OutlineGenerationError).code).toBe("outline_invalid");
    expect((error as OutlineGenerationError).issues.length).toBeGreaterThan(0);
    expect(runner.generateCalls).toHaveLength(2);
  });

  it("does not try to repair model transport failures", async () => {
    const runner = new FakeModelRunner({
      generate: async () => {
        throw new ModelError("auth", "模型鉴权失败");
      },
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });

    await expect(ai.outline(outlineInput)).rejects.toMatchObject({ code: "auth" });
    expect(runner.generateCalls).toHaveLength(1);
  });
});

describe("extractJsonObject", () => {
  it("accepts plain JSON, fenced JSON, and JSON in surrounding prose", () => {
    expect(extractJsonObject('{"a":1}')).toBe('{"a":1}');
    expect(extractJsonObject('```json\n{"a":{"b":"}"}}\n```')).toBe('{"a":{"b":"}"}}');
    expect(extractJsonObject('这里是结果：{"a":1}，请查收')).toBe('{"a":1}');
  });

  it("returns null when no complete object exists", () => {
    expect(extractJsonObject("没有对象")).toBeNull();
    expect(extractJsonObject('{"a":1')).toBeNull();
    expect(extractJsonObject('{"a":"未闭合}')).toBeNull();
  });
});
