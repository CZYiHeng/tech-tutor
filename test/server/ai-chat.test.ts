import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTutorAI,
  type ChatContextInput,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { makeCourse } from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const course = makeCourse();
const history = Array.from({ length: 10 }, (_, index) => ({
  user: `问题${index + 1}`,
  assistant: `回答${index + 1}`,
}));

const chatInput: ChatContextInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
  explanation: "## 问题背景\n\n当前讲解正文。",
  history,
  question: "为什么需要异步？",
};

describe("TutorAI.chat", () => {
  it("registers the chat use case with its prompt reference", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("chat", "1")?.prompt).toEqual({
      id: "chat",
      version: "1",
    });
  });

  it("streams follow-up text with current explanation and trimmed history", async () => {
    const runner = new FakeModelRunner({
      stream: async function* () {
        yield "这是";
        yield "回答。";
      },
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });
    const controller = new AbortController();

    const result = await ai.chat(chatInput, { signal: controller.signal });
    const chunks: string[] = [];
    for await (const chunk of result.chunks) chunks.push(chunk);

    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "chat",
      promptVersion: "1",
    });
    expect(chunks.join("")).toBe("这是回答。");
    expect(runner.streamCalls).toHaveLength(1);
    expect(runner.streamCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.streamCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("追问导师");
    // 10 轮历史保留最近 8 轮，加上系统消息和最后的上下文/问题。
    expect(messages).toHaveLength(1 + 8 * 2 + 1);
    expect(messages[1]?.content).toBe("问题3");
    expect(messages[2]?.content).toBe("回答3");
    expect(messages.at(-1)?.role).toBe("user");
    expect(messages.at(-1)?.content).toContain("CURRENT_EXPLANATION");
    expect(messages.at(-1)?.content).toContain("当前讲解正文。");
    expect(messages.at(-1)?.content).toContain("为什么需要异步？");
  });
});
