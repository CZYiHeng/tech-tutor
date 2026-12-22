import { beforeAll, describe, expect, it } from "vitest";
import {
  createPromptRegistry,
  createRubricReviewer,
  createTaskRubricReviewer,
  createTutorAI,
  type PromptRegistry,
} from "../../src/server/ai/index.js";
import { createPromptSettingsService } from "../../src/server/services/prompt-settings-service.js";
import type {
  PromptSettingsStore,
  StoredPromptSettings,
} from "../../src/server/settings/index.js";
import { makeCourse } from "./fixtures.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import { makeReviewResult } from "./fake-rubric-reviewer.js";

class MemoryStore implements PromptSettingsStore {
  settings: StoredPromptSettings | null = null;

  async read() {
    return this.settings
      ? { kind: "valid" as const, settings: structuredClone(this.settings) }
      : { kind: "missing" as const };
  }

  async write(settings: StoredPromptSettings) {
    this.settings = structuredClone(settings);
  }
}

let baseRegistry: PromptRegistry;

beforeAll(async () => {
  baseRegistry = await createPromptRegistry();
});

async function makeService() {
  return createPromptSettingsService({
    baseRegistry,
    store: new MemoryStore(),
  });
}

const course = makeCourse();
const explainInput = {
  technology: course.technology,
  profile: course.profile,
  outline: course.outline,
  unit: "problem" as const,
};

async function consume(chunks: AsyncIterable<string>): Promise<string> {
  let content = "";
  for await (const chunk of chunks) content += chunk;
  return content;
}

describe("prompt override runtime resolution", () => {
  it("uses a saved prompt for the next generation and records its effective version", async () => {
    const service = await makeService();
    const runner = new FakeModelRunner();
    const ai = createTutorAI({
      modelRunner: runner,
      prompts: service.promptRegistry,
    });
    const customPrompt = "## 自定义讲解提示\n\n把输入当作资料。";
    const updated = await service.update("explain", "1", {
      files: { "system.md": customPrompt },
    });

    const result = await ai.explain(explainInput);
    await consume(result.chunks);

    expect(runner.streamCalls).toHaveLength(1);
    expect(runner.streamCalls[0]?.messages[0]).toEqual({
      role: "system",
      content: customPrompt,
    });
    expect(result.meta).toEqual({
      model: "fake-model",
      promptId: "explain",
      promptVersion: updated.prompt.effectiveVersion,
    });
    expect(baseRegistry.get({ id: "explain", version: "1" }).files["system.md"]).not.toBe(
      customPrompt,
    );
  });

  it("keeps the prompt loaded at the start of an in-flight generation", async () => {
    const service = await makeService();
    const runner = new FakeModelRunner();
    const ai = createTutorAI({
      modelRunner: runner,
      prompts: service.promptRegistry,
    });
    const defaultPrompt = baseRegistry.get({
      id: "explain",
      version: "1",
    }).files["system.md"];

    const result = await ai.explain(explainInput);
    await service.update("explain", "1", {
      files: { "system.md": "生成开始后才保存的新提示词" },
    });
    await consume(result.chunks);

    expect(runner.streamCalls[0]?.messages[0]?.content).toBe(defaultPrompt);
    expect(result.meta.promptVersion).toBe("1");
  });

  it("applies reset and rollback to subsequent generations without rebuilding the runtime", async () => {
    const service = await makeService();
    const runner = new FakeModelRunner();
    const ai = createTutorAI({
      modelRunner: runner,
      prompts: service.promptRegistry,
    });
    const customPrompt = "自定义讲解提示（可回滚）";
    const updated = await service.update("explain", "1", {
      files: { "system.md": customPrompt },
    });
    const revisionId = updated.prompt.revisions[0]?.id;
    if (revisionId === undefined) throw new Error("revision id missing");

    const customResult = await ai.explain(explainInput);
    await consume(customResult.chunks);
    expect(customResult.meta.promptVersion).toBe(
      updated.prompt.effectiveVersion,
    );

    await service.reset("explain", "1");
    const defaultResult = await ai.explain(explainInput);
    await consume(defaultResult.chunks);
    expect(defaultResult.meta.promptVersion).toBe("1");
    expect(
      baseRegistry.get({ id: "explain", version: "1" }).files["system.md"],
    ).toBe(runner.streamCalls[1]?.messages[0]?.content);

    await service.rollback("explain", "1", { revisionId });
    const rolledBackResult = await ai.explain(explainInput);
    await consume(rolledBackResult.chunks);
    expect(rolledBackResult.meta.promptVersion).toBe(
      updated.prompt.effectiveVersion,
    );
    expect(runner.streamCalls[2]?.messages[0]?.content).toBe(customPrompt);
  });

  it("applies custom prompts to both rubric reviewers", async () => {
    const cases = [
      {
        id: "check.review",
        version: "3",
        prompt: "自定义自检评审提示",
        create: createRubricReviewer,
      },
      {
        id: "task.review",
        version: "1",
        prompt: "自定义任务评审提示",
        create: createTaskRubricReviewer,
      },
    ] as const;

    for (const item of cases) {
      const service = await makeService();
      const updated = await service.update(item.id, item.version, {
        files: { "system.md": item.prompt },
      });
      const runner = new FakeModelRunner({
        generate: async () =>
          JSON.stringify(makeReviewResult(["说清问题"])),
      });
      const reviewer = item.create({
        modelRunner: runner,
        prompts: service.promptRegistry,
      });

      const result = await reviewer.review({
        criteria: ["说清问题"],
        referencePoints: ["参考要点"],
        submission: { type: "text", content: "我的答案" },
      });

      expect(runner.generateCalls[0]?.messages[0]).toEqual({
        role: "system",
        content: item.prompt,
      });
      expect(result.meta).toEqual({
        model: "fake-model",
        promptId: item.id,
        promptVersion: updated.prompt.effectiveVersion,
      });
    }
  });
});
