import type {
  CallApiFunction,
  CallApiOptionsParams,
  ProviderResponse,
} from "promptfoo";
import type { GenerationMeta, RubricReviewer } from "../src/shared/index.js";
import type {
  ModelRunner,
  TutorAI,
} from "../src/server/ai/index.js";
import {
  findEvalScenario,
  type EvalScenario,
} from "./scenarios.js";

export interface EvalProviderRuntime {
  readonly tutorAI: TutorAI;
  readonly reviewer: RubricReviewer;
  readonly taskReviewer: RubricReviewer;
  readonly promptManifestDigest: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "未知错误";
}

function compactJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

async function runScenario(
  runtime: EvalProviderRuntime,
  scenario: EvalScenario,
  options: CallApiOptionsParams | undefined,
): Promise<{ readonly output: string; readonly meta: GenerationMeta }> {
  const signal = options?.abortSignal;
  switch (scenario.kind) {
    case "outline": {
      const result = await runtime.tutorAI.outline(scenario.input, {
        signal,
      });
      return { output: compactJson(result.outline), meta: result.meta };
    }
    case "explain": {
      const result = await runtime.tutorAI.explain(scenario.input, {
        signal,
      });
      let output = "";
      for await (const chunk of result.chunks) {
        output += chunk;
      }
      if (output.trim().length === 0) {
        throw new Error("模型返回了空讲解。");
      }
      return { output, meta: result.meta };
    }
    case "check.define": {
      const result = await runtime.tutorAI.defineCheck(scenario.input, {
        signal,
      });
      return { output: compactJson(result.draft), meta: result.meta };
    }
    case "review": {
      const result = await runtime.reviewer.review(scenario.input, {
        signal,
      });
      return { output: compactJson(result.review), meta: result.meta };
    }
    case "task.define": {
      const result = await runtime.tutorAI.defineTask(scenario.input, {
        signal,
      });
      return { output: compactJson(result.draft), meta: result.meta };
    }
    case "task.review": {
      const result = await runtime.taskReviewer.review(scenario.input, {
        signal,
      });
      return { output: compactJson(result.review), meta: result.meta };
    }
    case "focus": {
      const result = await runtime.tutorAI.focusLesson(scenario.input, {
        signal,
      });
      let output = "";
      for await (const chunk of result.chunks) {
        output += chunk;
      }
      if (output.trim().length === 0) {
        throw new Error("模型返回了空微课。");
      }
      return { output, meta: result.meta };
    }
    case "task-focus": {
      const result = await runtime.tutorAI.taskFocusLesson(scenario.input, {
        signal,
      });
      let output = "";
      for await (const chunk of result.chunks) {
        output += chunk;
      }
      if (output.trim().length === 0) {
        throw new Error("模型返回了空微课。");
      }
      return { output, meta: result.meta };
    }
    case "example": {
      const result = await runtime.tutorAI.example(scenario.input, {
        signal,
      });
      let output = "";
      for await (const chunk of result.chunks) {
        output += chunk;
      }
      if (output.trim().length === 0) {
        throw new Error("模型返回了空示例。");
      }
      return { output, meta: result.meta };
    }
    case "glossary": {
      const result = await runtime.tutorAI.glossary(scenario.input, {
        signal,
      });
      return { output: compactJson(result.glossary), meta: result.meta };
    }
    case "job.analyze": {
      const result = await runtime.tutorAI.jobAnalyze(scenario.input, {
        signal,
      });
      return { output: compactJson(result.draft), meta: result.meta };
    }
  }
}

/**
 * Promptfoo 只负责编排场景、断言和 LLM rubric；实际生成必须走仓库的 TutorAI，
 * 这样评测使用的提示词、schema 和错误路径与产品相同。
 */
export function createTutorEvalProvider(
  runtime: EvalProviderRuntime,
): CallApiFunction {
  const provider: CallApiFunction = async (
    _prompt,
    context,
    options,
  ) => {
    const scenarioId = context?.vars?.scenarioId;
    if (typeof scenarioId !== "string") {
      return { error: "评测场景缺少 scenarioId。" };
    }
    const scenario = findEvalScenario(scenarioId);
    if (!scenario) {
      return { error: `未知评测场景：${scenarioId}` };
    }

    try {
      const { output, meta } = await runScenario(runtime, scenario, options);
      const response: ProviderResponse = {
        output,
        metadata: {
          scenarioId: scenario.id,
          kind: scenario.kind,
          model: meta.model,
          promptId: meta.promptId,
          promptVersion: meta.promptVersion,
          promptManifestDigest: runtime.promptManifestDigest,
        },
      };
      return response;
    } catch (error) {
      return { error: errorMessage(error) };
    }
  };
  provider.label = "TutorAI（仓库提示词）";
  return provider;
}

/**
 * LLM rubric 的评审 provider。它使用与评估对象相同的已配置模型；
 * 因此结果只是辅助信号，必须配合确定性断言和人工复核。
 */
export function createTutorJudgeProvider(
  modelRunner: ModelRunner,
): CallApiFunction {
  const provider: CallApiFunction = async (prompt, _context, options) => {
    try {
      const output = await modelRunner.generate(
        [{ role: "user", content: prompt }],
        { signal: options?.abortSignal, temperature: 0 },
      );
      return { output };
    } catch (error) {
      return { error: errorMessage(error) };
    }
  };
  provider.label = "TutorAI judge（同一已配置模型）";
  return provider;
}
