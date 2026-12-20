import type {
  CallApiFunction,
  EvaluateTestSuite,
} from "promptfoo";
import { createDeterministicAssertion } from "./assertions.js";
import { EVAL_SCENARIOS } from "./scenarios.js";

export const EVAL_PROMPT_MARKER = "TechTutor prompt evaluation: {{scenarioId}}";

/**
 * 组装 Promptfoo test suite。prompt marker 只是编排用的场景选择器；
 * 真正的 outline/explain/check/review 提示词由 provider 从 prompts/ 加载。
 */
export function buildEvalTestSuite(
  provider: CallApiFunction,
  judge: CallApiFunction,
): EvaluateTestSuite {
  return {
    description: "TechTutor prompt evaluation (fixed synthetic scenarios)",
    prompts: [EVAL_PROMPT_MARKER],
    providers: [provider],
    writeLatestResults: false,
    defaultTest: {
      options: {
        provider: judge,
      },
    },
    tests: EVAL_SCENARIOS.map((scenario) => ({
      description: scenario.description,
      vars: { scenarioId: scenario.id },
      assert: [
        {
          type: "javascript",
          value: createDeterministicAssertion(scenario),
        },
        {
          type: "llm-rubric",
          value: scenario.rubric,
        },
      ],
    })),
  } as EvaluateTestSuite;
}
