import { describe, expect, it } from "vitest";
import {
  createContextBuilder,
  selectChatHistory,
  type ChatContextInput,
} from "../../src/server/ai/index.js";
import { makeCourse } from "./fixtures.js";

const course = makeCourse();

const baseInput: ChatContextInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
  explanation: "## 问题背景\n\n当前讲解正文。",
  history: [],
  question: "为什么旧办法不够？",
};

describe("selectChatHistory", () => {
  const exchanges = [
    { user: "aaa", assistant: "bbb" },
    { user: "ccc", assistant: "ddd" },
    { user: "eee", assistant: "fff" },
  ];

  it("keeps the most recent exchanges within count and character budgets", () => {
    expect(
      selectChatHistory(exchanges, { maxHistoryExchanges: 2, maxHistoryChars: 100 }),
    ).toEqual(exchanges.slice(1));
    expect(selectChatHistory(exchanges, { maxHistoryChars: 12 })).toEqual(
      exchanges.slice(1),
    );
    expect(selectChatHistory(exchanges, { maxHistoryChars: 5 })).toEqual([]);
  });
});

describe("createContextBuilder", () => {
  it("places selected history before the final context-and-question turn", () => {
    const history = [
      { user: "问题一", assistant: "回答一" },
      { user: "问题二", assistant: "回答二" },
      { user: "问题三", assistant: "回答三" },
    ];
    const builder = createContextBuilder({
      maxHistoryExchanges: 2,
      maxHistoryChars: 1000,
    });

    const messages = builder.buildChatMessages({ ...baseInput, history });

    expect(messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
      "user",
    ]);
    expect(messages[0]?.content).toBe("问题二");
    expect(messages[1]?.content).toBe("回答二");
    expect(messages[2]?.content).toBe("问题三");
    expect(messages[3]?.content).toBe("回答三");

    const finalContent = messages.at(-1)?.content ?? "";
    expect(finalContent).toContain("CURRENT_EXPLANATION");
    expect(finalContent).toContain("当前讲解正文。");
    expect(finalContent).toContain("我的问题：");
    expect(finalContent).toContain("为什么旧办法不够？");
    expect(finalContent).toContain('"technology": "Kafka"');
    expect(finalContent).toContain('"kind": "problem"');
  });

  it("keeps the current explanation even when the history budget is zero", () => {
    const builder = createContextBuilder({ maxHistoryChars: 0 });

    const messages = builder.buildChatMessages({
      ...baseInput,
      history: [{ user: "问题一", assistant: "回答一" }],
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.role).toBe("user");
    expect(messages[0]?.content).toContain("当前讲解正文。");
    expect(messages[0]?.content).toContain("为什么旧办法不够？");
  });
});
