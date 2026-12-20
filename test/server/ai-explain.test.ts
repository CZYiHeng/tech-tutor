import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTutorAI,
  type ExplainInput,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { makeCourse } from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const course = makeCourse();
const explainInput: ExplainInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem",
};

describe("TutorAI.explain", () => {
  it("registers the explain use case with its prompt reference", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("explain", "1")?.prompt).toEqual({
      id: "explain",
      version: "1",
    });
  });

  it("streams Markdown with the current unit, profile, and outline context", async () => {
    const runner = new FakeModelRunner({
      stream: async function* () {
        yield "## 问题";
        yield "\n\n旧办法不够。";
      },
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });
    const controller = new AbortController();

    const result = await ai.explain(explainInput, {
      signal: controller.signal,
    });
    const chunks: string[] = [];
    for await (const chunk of result.chunks) chunks.push(chunk);

    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "explain",
      promptVersion: "1",
    });
    expect(chunks.join("")).toBe("## 问题\n\n旧办法不够。");
    expect(runner.streamCalls).toHaveLength(1);
    expect(runner.streamCalls[0]?.options?.signal).toBe(controller.signal);

    const call = runner.streamCalls[0];
    expect(call?.messages[0]?.role).toBe("system");
    expect(call?.messages[0]?.content).toContain("讲解导师");
    expect(call?.messages[0]?.content).not.toContain("Kafka");

    const userContent = call?.messages[1]?.content ?? "";
    const jsonStart = userContent.indexOf("{");
    const jsonEnd = userContent.lastIndexOf("}");
    const payload = JSON.parse(userContent.slice(jsonStart, jsonEnd + 1)) as {
      technology: string;
      profile: { level: string; goal: string };
      outline: { title: string };
      unit: { kind: string; title: string; focus: string };
    };
    expect(payload.technology).toBe("Kafka");
    expect(payload.profile).toEqual(course.profile);
    expect(payload.outline.title).toBe(course.outline.title);
    expect(payload.unit).toEqual({
      kind: "problem",
      title: "problem title",
      focus: "problem focus",
    });
  });
});
