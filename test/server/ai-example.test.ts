import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTutorAI,
  exampleUseCase,
  type ExampleInput,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { makeCourse } from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const course = makeCourse();
const exampleInput: ExampleInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
  explanation: "## 当前讲解\n\n旧办法需要同步等待下游。",
  task: {
    title: "设计消息积压处理方案",
    goal: "为高峰期消息积压设计可落地的处理方案。",
    deliverable: "一份包含目标、方案比较、取舍和验证方式的设计文档。",
    constraints: ["不运行代码", "至少比较一个替代方案"],
    hints: ["先列出业务对顺序的要求"],
    criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
  },
};

describe("TutorAI.example", () => {
  it("registers the example use case with its prompt reference", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("example", "1")?.prompt).toEqual({
      id: "example",
      version: "1",
    });
  });

  it("streams Markdown with the task criterion structure and unit context", async () => {
    const runner = new FakeModelRunner({
      stream: async function* () {
        yield "## 完整示例";
        yield "\n\n示例正文。";
      },
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });
    const controller = new AbortController();

    const result = await ai.example(exampleInput, {
      signal: controller.signal,
    });
    const chunks: string[] = [];
    for await (const chunk of result.chunks) chunks.push(chunk);

    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "example",
      promptVersion: "1",
    });
    expect(chunks.join("")).toBe("## 完整示例\n\n示例正文。");
    expect(runner.streamCalls).toHaveLength(1);
    expect(runner.streamCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.streamCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("示例导师");
    expect(messages[0]?.content).toContain("完整示例");
    expect(messages[0]?.content).toContain("推理过程");
    expect(messages[0]?.content).toContain("常见错误");
    expect(messages[0]?.content).toContain("对照评分标准");
    const userContent = messages[1]?.content ?? "";
    const jsonStart = userContent.indexOf("{");
    const jsonEnd = userContent.lastIndexOf("}");
    const payload = JSON.parse(userContent.slice(jsonStart, jsonEnd + 1)) as {
      explanation: string;
      task: { title: string; criteria: string[] };
      unit: { kind: string; title: string };
    };
    expect(payload.explanation).toContain("旧办法需要同步等待");
    expect(payload.task.title).toBe("设计消息积压处理方案");
    expect(payload.task.criteria).toEqual([
      "说明方案目标与边界",
      "说明关键取舍及理由",
    ]);
    expect(payload.unit).toEqual({
      kind: "problem",
      title: "problem title",
      focus: "problem focus",
    });
    expect(userContent).not.toContain("referencePoints");
  });

  it("rejects hidden reference points in the example input", () => {
    expect(exampleUseCase.inputSchema.safeParse(exampleInput).success).toBe(true);
    expect(
      exampleUseCase.inputSchema.safeParse({
        ...exampleInput,
        task: {
          ...exampleInput.task,
          referencePoints: ["隐藏参考要点"],
        },
      }).success,
    ).toBe(false);
  });
});
