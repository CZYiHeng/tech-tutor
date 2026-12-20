import type { PromptManifest } from "../src/server/ai/index.js";
import { EVAL_SCENARIOS } from "./scenarios.js";

export interface EvalAssertionReport {
  readonly type: string;
  readonly value?: string;
  readonly pass: boolean;
  readonly score: number;
  readonly reason: string;
}

export interface EvalPromptInfo {
  readonly id: string;
  readonly version: string;
  readonly model: string;
  readonly manifestDigest: string;
}

export interface EvalScenarioReport {
  readonly scenarioId: string;
  readonly kind: string;
  readonly description: string;
  readonly success: boolean;
  readonly score: number;
  readonly error: string | null;
  readonly prompt: EvalPromptInfo | null;
  readonly output: string | null;
  readonly assertions: readonly EvalAssertionReport[];
}

export interface EvalReport {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly evalId: string;
  readonly model: string;
  readonly promptManifestDigest: string;
  readonly promptManifest: PromptManifest;
  readonly summary: {
    readonly total: number;
    readonly passed: number;
    readonly failed: number;
    readonly errors: number;
  };
  readonly scenarios: readonly EvalScenarioReport[];
}

interface EvalAssertionComponentLike {
  readonly assertion?: {
    readonly type?: string;
    readonly value?: unknown;
  };
  readonly pass: boolean;
  readonly score: number;
  readonly reason: string;
}

interface EvalProviderResponseLike {
  readonly output?: unknown;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

interface EvalGradingResultLike {
  readonly componentResults?: readonly EvalAssertionComponentLike[] | null;
}

export interface EvalResultLike {
  readonly testCase: {
    readonly description?: string | null;
    readonly vars?: Readonly<Record<string, unknown>>;
  };
  readonly description?: string | null;
  readonly response?: EvalProviderResponseLike | undefined;
  readonly gradingResult?: EvalGradingResultLike | null;
  readonly success: boolean;
  readonly score: number;
  readonly error?: string | null;
}

export interface BuildReportInput {
  readonly evalId: string;
  readonly results: readonly EvalResultLike[];
  readonly model: string;
  readonly promptManifest: PromptManifest;
  readonly promptManifestDigest: string;
  readonly generatedAt?: string;
}

export function parseEvalReport(raw: string, label = "评测报告"): EvalReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `无法读取${label}：${error instanceof Error ? error.message : "不是合法 JSON"}`,
    );
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    (parsed as { schemaVersion?: unknown }).schemaVersion !== 1 ||
    !Array.isArray((parsed as { scenarios?: unknown }).scenarios) ||
    (parsed as { summary?: unknown }).summary === undefined
  ) {
    throw new Error(`${label}不是受支持的评测报告。`);
  }
  return parsed as EvalReport;
}

function stringField(
  source: Readonly<Record<string, unknown>> | undefined,
  field: string,
): string | null {
  const value = source?.[field];
  return typeof value === "string" ? value : null;
}

function outputString(output: unknown): string | null {
  if (typeof output === "string") return output;
  if (output === undefined || output === null) return null;
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

function assertionValue(assertion: unknown): string | undefined {
  if (typeof assertion !== "object" || assertion === null) return undefined;
  const value = (assertion as { value?: unknown }).value;
  return typeof value === "string" ? value : undefined;
}

export function buildEvalReport({
  evalId,
  results,
  model,
  promptManifest,
  promptManifestDigest,
  generatedAt = new Date().toISOString(),
}: BuildReportInput): EvalReport {
  const order = new Map(
    EVAL_SCENARIOS.map((scenario, index) => [scenario.id, index]),
  );
  const scenarios: EvalScenarioReport[] = results
    .map((result): EvalScenarioReport => {
      const scenarioId =
        stringField(result.testCase.vars, "scenarioId") ??
        result.testCase.description ??
        result.description ??
        "unknown";
      const scenario = EVAL_SCENARIOS.find((item) => item.id === scenarioId);
      const metadata = result.response?.metadata as
        | Record<string, unknown>
        | undefined;
      const promptId = stringField(metadata, "promptId");
      const promptVersion = stringField(metadata, "promptVersion");
      const prompt = promptId !== null && promptVersion !== null
        ? {
            id: promptId,
            version: promptVersion,
            model: stringField(metadata, "model") ?? model,
            manifestDigest:
              stringField(metadata, "promptManifestDigest") ??
              promptManifestDigest,
          }
        : null;
      const assertions = (result.gradingResult?.componentResults ?? []).map(
        (component): EvalAssertionReport => ({
          type: component.assertion?.type ?? "unknown",
          ...(assertionValue(component.assertion) === undefined
            ? {}
            : { value: assertionValue(component.assertion) }),
          pass: component.pass,
          score: component.score,
          reason: component.reason,
        }),
      );
      return {
        scenarioId,
        kind: scenario?.kind ?? "unknown",
        description: scenario?.description ?? scenarioId,
        success: result.success,
        score: result.score,
        error: result.error ?? null,
        prompt,
        output: outputString(result.response?.output),
        assertions,
      };
    })
    .sort(
      (a, b) =>
        (order.get(a.scenarioId) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(b.scenarioId) ?? Number.MAX_SAFE_INTEGER) ||
        a.scenarioId.localeCompare(b.scenarioId),
    );

  const passed = results.filter((result) => result.success).length;
  const errors = results.filter((result) => Boolean(result.error)).length;
  const failed = results.filter(
    (result) => !result.success && !result.error,
  ).length;

  return {
    schemaVersion: 1,
    generatedAt,
    evalId,
    model,
    promptManifestDigest,
    promptManifest,
    summary: {
      total: results.length,
      passed,
      failed,
      errors,
    },
    scenarios,
  };
}

function promptLabel(prompt: EvalPromptInfo | null): string {
  return prompt ? `${prompt.id}@${prompt.version}` : "未记录";
}

function escapeAngleBrackets(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function codeFence(value: string): string {
  const longestRun = Math.max(
    0,
    ...Array.from(value.matchAll(/`+/g), (match) => match[0].length),
  );
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `${fence}text\n${value}\n${fence}`;
}

function assertionTypeLabel(type: string): string {
  if (type === "javascript") return "确定性检查";
  if (type === "llm-rubric") return "LLM rubric（辅助）";
  return type;
}

export function renderEvalReportMarkdown(report: EvalReport): string {
  const lines: string[] = [
    "# TechTutor 提示词评测报告",
    "",
    `- Eval ID：\`${report.evalId}\``,
    `- 生成时间：${report.generatedAt}`,
    `- 模型：\`${report.model}\``,
    `- 提示词清单摘要：\`${report.promptManifestDigest}\``,
    `- 自动化结果：${report.summary.passed}/${report.summary.total} 通过，${report.summary.failed} 未通过，${report.summary.errors} 错误`,
    "",
    "> LLM rubric 只是辅助信号，不是客观验证；最终判断需要人工复核。",
    "",
    "## 提示词版本",
    "",
    ...report.promptManifest.prompts.map(
      (prompt) => `- \`${prompt.id}@${prompt.version}\``,
    ),
    "",
    "## 场景结果",
    "",
  ];

  for (const scenario of report.scenarios) {
    lines.push(
      `### ${escapeAngleBrackets(scenario.description)}`,
      "",
      `- 场景：\`${scenario.scenarioId}\`（${scenario.kind}）`,
      `- 自动结果：${scenario.success ? "通过" : scenario.error ? "错误" : "未通过"}`,
      `- 实际提示词：\`${promptLabel(scenario.prompt)}\``,
    );
    if (scenario.prompt) {
      lines.push(
        `- 评测模型：\`${scenario.prompt.model}\``,
        `- 清单摘要：\`${scenario.prompt.manifestDigest}\``,
      );
    }
    lines.push("");
    if (scenario.error) {
      lines.push(
        "错误：",
        "",
        "```text",
        escapeAngleBrackets(scenario.error),
        "```",
        "",
      );
    }
    if (scenario.output !== null) {
      lines.push("输出：", "", codeFence(scenario.output), "");
    }
    if (scenario.assertions.length > 0) {
      lines.push("断言：", "");
      for (const assertion of scenario.assertions) {
        lines.push(
          `- ${assertion.pass ? "通过" : "未通过"} · ${assertionTypeLabel(assertion.type)}：${escapeAngleBrackets(assertion.reason)}`,
        );
        if (assertion.value && assertion.type === "llm-rubric") {
          lines.push(`  - rubric：${escapeAngleBrackets(assertion.value)}`);
        }
      }
      lines.push("");
    }
  }

  lines.push(
    "## 人工复核",
    "",
    "自动化检查和 LLM rubric 不能代替人工判断。请逐项阅读输出与断言理由，核对事实准确性、学习者层级、是否越界、是否编造，以及评审是否忠实引用提交。",
    "",
    "- [ ] 已逐场景核对自动输出与断言理由",
    "- [ ] 已检查 LLM rubric 判断没有明显误判",
    "- [ ] 已确认没有真实用户数据或 API Key 进入报告",
    "- 复核人：",
    "- 日期：",
    "- 结论：通过 / 需要修改",
    "- 备注：",
    "",
    "报告只保存在被忽略的评测报告目录，不进入生产运行时。",
    "",
  );
  return lines.join("\n");
}

export function compareEvalReports(
  baseline: EvalReport,
  current: EvalReport,
): string[] {
  const lines: string[] = [
    `模型：${baseline.model} → ${current.model}`,
    baseline.promptManifestDigest === current.promptManifestDigest
      ? "提示词清单：未变化"
      : `提示词清单：已变化（${baseline.promptManifestDigest.slice(0, 12)} → ${current.promptManifestDigest.slice(0, 12)}）`,
    `自动化结果：${baseline.summary.passed}/${baseline.summary.total} → ${current.summary.passed}/${current.summary.total}`,
  ];

  const baselineById = new Map(
    baseline.scenarios.map((scenario) => [scenario.scenarioId, scenario]),
  );
  const currentById = new Map(
    current.scenarios.map((scenario) => [scenario.scenarioId, scenario]),
  );

  for (const scenario of current.scenarios) {
    const before = baselineById.get(scenario.scenarioId);
    if (!before) {
      lines.push(`+ 新增场景 ${scenario.scenarioId}：${scenario.success ? "通过" : "未通过"}`);
      continue;
    }
    const beforeResult = before.success ? "通过" : before.error ? "错误" : "未通过";
    const currentResult = scenario.success
      ? "通过"
      : scenario.error
        ? "错误"
        : "未通过";
    const promptChange =
      promptLabel(before.prompt) === promptLabel(scenario.prompt)
        ? ""
        : `；提示词 ${promptLabel(before.prompt)} → ${promptLabel(scenario.prompt)}`;
    lines.push(
      `${scenario.scenarioId}：${beforeResult} → ${currentResult}${promptChange}`,
    );
    if (scenario.error) {
      lines.push(`  错误：${scenario.error}`);
    }
    for (const assertion of scenario.assertions.filter(
      (item) => !item.pass,
    )) {
      lines.push(
        `  失败断言（${assertionTypeLabel(assertion.type)}）：${assertion.reason}`,
      );
    }
  }

  for (const scenario of baseline.scenarios) {
    if (!currentById.has(scenario.scenarioId)) {
      lines.push(`- 已移除场景 ${scenario.scenarioId}`);
    }
  }

  return lines;
}
