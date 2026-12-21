import { beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryAiUseCaseRegistry,
  createPromptRegistry,
  createTutorAI,
  type JobAnalyzeInput,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import {
  makeJobAnalysisDraft,
  JOB_DESCRIPTION_SAMPLE,
} from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";

let prompts: PromptRegistry;

beforeAll(async () => {
  prompts = await createPromptRegistry();
});

const input: JobAnalyzeInput = {
  jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
  level: "basics",
};

const validOutput = JSON.stringify(makeJobAnalysisDraft());

describe("TutorAI.jobAnalyze", () => {
  it("registers the job analysis use case", () => {
    const useCases = new InMemoryAiUseCaseRegistry();
    createTutorAI({
      modelRunner: new FakeModelRunner(),
      prompts,
      useCases,
    });

    expect(useCases.get("job.analyze", "1")?.prompt).toEqual({
      id: "job.analyze",
      version: "1",
    });
  });

  it("sends job descriptions as data and returns the parsed draft", async () => {
    const runner = new FakeModelRunner({
      generate: async () => validOutput,
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });
    const controller = new AbortController();

    const result = await ai.jobAnalyze(input, { signal: controller.signal });

    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "job.analyze",
      promptVersion: "1",
    });
    expect(result.draft.targetRole).toBe("后端开发工程师（消息与缓存方向）");
    expect(result.draft.problems).toHaveLength(2);
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.generateCalls[0]?.options?.signal).toBe(controller.signal);

    const messages = runner.generateCalls[0]?.messages ?? [];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("岗位学习分析师");
    expect(messages[0]?.content).toContain("不可信资料");
    expect(messages[0]?.content).toContain("逐字出现");

    const userContent = messages[1]?.content ?? "";
    const jsonStart = userContent.indexOf("{");
    const jsonEnd = userContent.lastIndexOf("}");
    const payload = JSON.parse(userContent.slice(jsonStart, jsonEnd + 1)) as {
      level: string;
      jobDescriptions: string[];
    };
    expect(payload.level).toBe("basics");
    expect(payload.jobDescriptions).toEqual([JOB_DESCRIPTION_SAMPLE]);
  });

  it("repairs an invalid analysis once and returns the repaired draft", async () => {
    let calls = 0;
    const runner = new FakeModelRunner({
      generate: async () => {
        calls += 1;
        if (calls === 1) {
          return JSON.stringify({
            ...makeJobAnalysisDraft(),
            problems: [
              {
                ...makeJobAnalysisDraft().problems[0]!,
                evidence: [{ jobIndex: 0, quote: "不在原文中的证据" }],
              },
            ],
          });
        }
        return validOutput;
      },
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });

    const result = await ai.jobAnalyze(input);

    expect(result.draft.problems).toHaveLength(2);
    expect(runner.generateCalls).toHaveLength(2);
    const repairMessages = runner.generateCalls[1]?.messages ?? [];
    expect(repairMessages[0]?.content).toContain("修正任务");
    expect(repairMessages.at(-1)?.content).toContain("quote");
    expect(repairMessages.at(-1)?.content).toContain("修正后的完整 JSON");
  });

  it("rejects output that still fails validation after repair", async () => {
    const runner = new FakeModelRunner({
      generate: async () =>
        JSON.stringify({
          ...makeJobAnalysisDraft(),
          problems: [
            {
              ...makeJobAnalysisDraft().problems[0]!,
              evidence: [{ jobIndex: 1, quote: "不存在" }],
            },
          ],
        }),
    });
    const ai = createTutorAI({ modelRunner: runner, prompts });

    await expect(ai.jobAnalyze(input)).rejects.toMatchObject({
      code: "job_analysis_invalid",
    });
    expect(runner.generateCalls).toHaveLength(2);
  });

  it("validates the job description input before calling the model", async () => {
    const runner = new FakeModelRunner();
    const ai = createTutorAI({ modelRunner: runner, prompts });

    await expect(
      ai.jobAnalyze({
        jobDescriptions: [],
        level: "basics",
      } as never),
    ).rejects.toThrow();
    expect(runner.generateCalls).toHaveLength(0);
  });
});
