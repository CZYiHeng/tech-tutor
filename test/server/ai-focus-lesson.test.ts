import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTutorAI,
  taskFocusLessonUseCase,
  type FocusLessonInput,
  type PromptRegistry,
  type TaskFocusLessonInput,
} from "../../src/server/ai/index.js";
import { makeCourse } from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const course = makeCourse();
const focusInput: FocusLessonInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
  explanation: "## 当前讲解\n\n旧办法需要同步等待下游。",
  question: "为什么消息积压时 Kafka 有用？",
  submission: "我还没说清楚旧办法的代价。",
  criterion: "说清旧办法为何不够",
  result: "partial",
  evidence: "答案提到了旧办法，但没有说明等待关系。",
  comment: "需要补充同步等待的代价。",
  learningPlan: "先对比同步调用和异步解耦，再补齐旧办法的具体代价。",
  mode: "reinforce",
};

const taskFocusInput: TaskFocusLessonInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
  explanation: "## 当前讲解\n\n旧办法需要同步等待下游。",
  task: {
    title: "设计一个消息处理方案",
    goal: "为给定场景设计一个取舍清晰的方案。",
    deliverable: "一份包含目标、方案比较和取舍理由的设计文档。",
    constraints: ["不要运行代码", "至少比较一个替代方案"],
    hints: ["先列出目标和限制"],
    criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
  },
  submission: "第一版设计文档",
  criterion: "说明关键取舍及理由",
  result: "partial",
  evidence: "比较了替代方案但理由不足。",
  comment: "需要补充取舍理由。",
  learningPlan: "补充替代方案的代价比较后重提。",
  mode: "reinforce",
};

describe("TutorAI.focusLesson", () => {
  it("registers the focus lesson use case with its prompt reference", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("focus.lesson", "1")?.prompt).toEqual({
      id: "focus.lesson",
      version: "1",
    });
  });

  it("streams Markdown with the criterion, plan, answer, and unit context", async () => {
    const runner = new FakeModelRunner({
      stream: async function* () {
        yield "## 学习目标";
        yield "\n\n补上讲清旧办法的代价。";
      },
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });
    const controller = new AbortController();

    const result = await ai.focusLesson(focusInput, {
      signal: controller.signal,
    });
    const chunks: string[] = [];
    for await (const chunk of result.chunks) chunks.push(chunk);

    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "focus.lesson",
      promptVersion: "1",
    });
    expect(chunks.join("")).toBe(
      "## 学习目标\n\n补上讲清旧办法的代价。",
    );
    expect(runner.streamCalls).toHaveLength(1);
    expect(runner.streamCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.streamCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("针对性微课");
    expect(messages[0]?.content).toContain("学习目标");
    expect(messages[0]?.content).toContain("小练习");
    const userContent = messages[1]?.content ?? "";
    const jsonStart = userContent.indexOf("{");
    const jsonEnd = userContent.lastIndexOf("}");
    const payload = JSON.parse(userContent.slice(jsonStart, jsonEnd + 1)) as {
      mode: string;
      criterion: string;
      learningPlan: string;
      explanation: string;
      unit: { kind: string; title: string };
    };
    expect(payload.mode).toBe("reinforce");
    expect(payload.criterion).toBe("说清旧办法为何不够");
    expect(payload.learningPlan).toContain("对比同步调用");
    expect(payload.explanation).toContain("旧办法需要同步等待");
    expect(payload.unit).toEqual({
      kind: "problem",
      title: "problem title",
      focus: "problem focus",
    });
    expect(userContent).not.toContain("referencePoints");
  });
});

describe("TutorAI.taskFocusLesson", () => {
  it("registers the task focus lesson use case with its prompt reference", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("task.focus.lesson", "1")?.prompt).toEqual({
      id: "task.focus.lesson",
      version: "1",
    });
  });

  it("streams Markdown with public task fields and rejects hidden task fields", async () => {
    const runner = new FakeModelRunner({
      stream: async function* () {
        yield "## 学习目标";
        yield "\n\n补上取舍理由。";
      },
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });
    const controller = new AbortController();

    const result = await ai.taskFocusLesson(taskFocusInput, {
      signal: controller.signal,
    });
    const chunks: string[] = [];
    for await (const chunk of result.chunks) chunks.push(chunk);

    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "task.focus.lesson",
      promptVersion: "1",
    });
    expect(chunks.join("")).toBe("## 学习目标\n\n补上取舍理由。");
    expect(runner.streamCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.streamCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("针对性微课");
    expect(messages[0]?.content).toContain("学习目标");
    const userContent = messages[1]?.content ?? "";
    const jsonStart = userContent.indexOf("{");
    const jsonEnd = userContent.lastIndexOf("}");
    const payload = JSON.parse(userContent.slice(jsonStart, jsonEnd + 1)) as {
      task: { title: string; criteria: string[] };
      criterion: string;
      learningPlan: string;
    };
    expect(payload.task.title).toBe("设计一个消息处理方案");
    expect(payload.task.criteria).toEqual([
      "说明方案目标与边界",
      "说明关键取舍及理由",
    ]);
    expect(payload.criterion).toBe("说明关键取舍及理由");
    expect(payload.learningPlan).toContain("代价比较");
    expect(userContent).not.toContain("referencePoints");

    expect(
      taskFocusLessonUseCase.inputSchema.safeParse({
        ...taskFocusInput,
        task: {
          ...taskFocusInput.task,
          referencePoints: ["隐藏参考要点"],
        },
      }).success,
    ).toBe(false);
  });
});
