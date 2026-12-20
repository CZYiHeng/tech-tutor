import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTutorAI,
  type GlossaryInput,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { UNIT_KINDS } from "../../src/shared/index.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import { makeCourse } from "./fixtures.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const course = makeCourse();
const glossaryInput: GlossaryInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  units: UNIT_KINDS.map((unitId) => ({
    unitId,
    explanation:
      unitId === "mechanism"
        ? "线程通过 std::mutex 与 std::condition_variable 协调共享数据。"
        : null,
  })),
};

const validOutput = JSON.stringify({
  terms: [
    {
      term: "std::mutex",
      definition: "互斥量，用来保护临界区。",
      role: "让同一时刻只有一个线程进入被保护的代码。",
      problem: "避免多个线程无同步地修改同一份共享数据。",
    },
  ],
});

describe("TutorAI.glossary", () => {
  it("registers the glossary use case with its prompt reference", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("glossary", "1")?.prompt).toEqual({
      id: "glossary",
      version: "1",
    });
  });

  it("generates parsed glossary terms and sends the course context", async () => {
    const runner = new FakeModelRunner({
      generate: async () => validOutput,
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });
    const controller = new AbortController();

    const result = await ai.glossary(glossaryInput, {
      signal: controller.signal,
    });

    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "glossary",
      promptVersion: "1",
    });
    expect(result.glossary.terms).toHaveLength(1);
    expect(result.glossary.terms[0]?.term).toBe("std::mutex");
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.generateCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.generateCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("课程关键词编辑");
    expect(messages[0]?.content).toContain("解决什么问题");

    const userContent = messages[1]?.content ?? "";
    const jsonStart = userContent.indexOf("{");
    const jsonEnd = userContent.lastIndexOf("}");
    const payload = JSON.parse(userContent.slice(jsonStart, jsonEnd + 1)) as {
      outline: { title: string };
      units: Array<{ unitId: string; explanation: string | null }>;
    };
    expect(payload.outline.title).toBe(course.outline.title);
    expect(payload.units).toHaveLength(UNIT_KINDS.length);
    expect(
      payload.units.find((unit) => unit.unitId === "mechanism")?.explanation,
    ).toContain("std::condition_variable");
  });

  it("rejects malformed or schema-invalid model output", async () => {
    const invalidOutputs = [
      "不是 JSON",
      JSON.stringify({ terms: [] }),
      JSON.stringify({
        terms: [
          {
            term: "std::mutex",
            definition: "",
            role: "作用",
            problem: "问题",
          },
        ],
      }),
    ];

    for (const output of invalidOutputs) {
      const ai = createTutorAI({
        modelRunner: new FakeModelRunner({ generate: async () => output }),
        prompts,
      });
      await expect(ai.glossary(glossaryInput)).rejects.toMatchObject({
        code: "invalid_response",
      });
    }
  });

  it("validates five ordered units and explanation length", async () => {
    const ai = createTutorAI({
      modelRunner: new FakeModelRunner({ generate: async () => validOutput }),
      prompts,
    });
    const wrongOrder = {
      ...glossaryInput,
      units: [...glossaryInput.units].reverse(),
    };
    await expect(ai.glossary(wrongOrder as never)).rejects.toThrow();
    const tooLong = {
      ...glossaryInput,
      units: glossaryInput.units.map((unit, index) =>
        index === 0 ? { ...unit, explanation: "x".repeat(8001) } : unit,
      ),
    };
    await expect(ai.glossary(tooLong as never)).rejects.toThrow();
  });
});
