import type { GradingResult } from "promptfoo";
import { z } from "zod";
import {
  checkReviewResultSchema,
  glossaryTermsSchema,
  jobAnalysisDraftSchema,
  outlineSchema,
  reviewResultWithPlanSchema,
  taskDraftSchema,
} from "../src/shared/index.js";
import type { EvalScenario } from "./scenarios.js";

const checkDraftSchema = z
  .object({
    question: z.string().trim().min(1).max(1000),
    criteria: z.array(z.string().trim().min(1).max(300)).min(2).max(5),
    referencePoints: z.array(z.string().trim().min(1).max(500)).min(2).max(8),
  })
  .strict();

function pass(reason: string): GradingResult {
  return { pass: true, score: 1, reason };
}

function fail(reason: string): GradingResult {
  return { pass: false, score: 0, reason };
}

function issuesFrom(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("；");
}

function parseJsonOutput(output: string): unknown {
  return JSON.parse(output) as unknown;
}

function assertOutlineOutput(output: string): GradingResult {
  let parsed: unknown;
  try {
    parsed = parseJsonOutput(output);
  } catch (error) {
    return fail(
      `大纲输出不是合法 JSON：${error instanceof Error ? error.message : "解析失败"}`,
    );
  }

  const outline = outlineSchema.safeParse(parsed);
  if (!outline.success) {
    return fail(`大纲未通过共享契约校验：${issuesFrom(outline.error)}`);
  }

  const kinds = outline.data.sections.map((section) => section.kind);
  if (
    kinds.join(",") !==
    "problem,model,mechanism,implementation,boundary"
  ) {
    return fail("大纲单元顺序不符合 problem→model→mechanism→implementation→boundary。");
  }
  return pass("大纲通过结构、长度和五单元顺序的确定性检查。");
}

function assertExplanationOutput(output: string): GradingResult {
  const text = output.trim();
  const withoutCode = text.replace(/```[\s\S]*?```/g, "");
  const failures: string[] = [];

  if (text.length < 300) {
    failures.push(`讲解过短（${text.length} 字符，至少 300）`);
  }
  if (!/(^|\n)#{1,6}\s+\S/.test(text)) {
    failures.push("缺少 Markdown 标题");
  }
  if (/<\s*(script|iframe|img)\b/i.test(withoutCode)) {
    failures.push("包含原始 script、iframe 或 img 标签");
  }
  if (/!\[[^\]]*\]\([^)]*\)/.test(withoutCode)) {
    failures.push("包含 Markdown 图片");
  }

  if (failures.length > 0) {
    return fail(failures.join("；"));
  }
  return pass(
    `讲解长度为 ${text.length} 字符，包含 Markdown 标题，代码块外没有原始 HTML、iframe、脚本或图片。`,
  );
}

function assertCheckDraftOutput(output: string): GradingResult {
  let parsed: unknown;
  try {
    parsed = parseJsonOutput(output);
  } catch (error) {
    return fail(
      `自检定义不是合法 JSON：${error instanceof Error ? error.message : "解析失败"}`,
    );
  }

  const draft = checkDraftSchema.safeParse(parsed);
  if (!draft.success) {
    return fail(`自检定义不符合公开要求：${issuesFrom(draft.error)}`);
  }
  const criteria = draft.data.criteria.map((criterion) => criterion.trim());
  if (new Set(criteria).size !== criteria.length) {
    return fail("自检评分标准存在重复项。");
  }
  return pass(
    `自检定义包含 1 道题、${criteria.length} 条去重评分标准和 ${draft.data.referencePoints.length} 条参考要点。`,
  );
}

function assertTaskDraftOutput(output: string): GradingResult {
  let parsed: unknown;
  try {
    parsed = parseJsonOutput(output);
  } catch (error) {
    return fail(
      `设计文档任务输出不是合法 JSON：${error instanceof Error ? error.message : "解析失败"}`,
    );
  }

  const draft = taskDraftSchema.safeParse(parsed);
  if (!draft.success) {
    return fail(`设计文档任务未通过共享契约校验：${issuesFrom(draft.error)}`);
  }
  const criteria = draft.data.criteria.map((criterion) => criterion.trim());
  if (new Set(criteria).size !== criteria.length) {
    return fail("设计文档任务的评分标准存在重复项。");
  }
  const publicText = JSON.stringify({
    title: draft.data.title,
    goal: draft.data.goal,
    deliverable: draft.data.deliverable,
    constraints: draft.data.constraints,
    hints: draft.data.hints,
    criteria: draft.data.criteria,
  });
  if (/<\s*(script|iframe|img)\b/i.test(publicText)) {
    return fail("设计文档任务的公开字段包含原始 script、iframe 或 img 标签。");
  }
  return pass(
    `设计文档任务通过结构校验：${criteria.length} 条评分标准、${draft.data.referencePoints.length} 条参考要点。`,
  );
}

function assertReviewOutput(
  output: string,
  expectedCriteria: readonly string[],
  requireReferenceAnswer: boolean,
): GradingResult {
  let parsed: unknown;
  try {
    parsed = parseJsonOutput(output);
  } catch (error) {
    return fail(
      `评审结果不是合法 JSON：${error instanceof Error ? error.message : "解析失败"}`,
    );
  }

  const reviewResult = requireReferenceAnswer
    ? checkReviewResultSchema.safeParse(parsed)
    : reviewResultWithPlanSchema.safeParse(parsed);
  if (!reviewResult.success) {
    return fail(`评审结果未通过共享契约校验：${issuesFrom(reviewResult.error)}`);
  }
  const reviewData = reviewResult.data;
  const criteria = reviewData.criteria;
  if (
    criteria.length !== expectedCriteria.length ||
    criteria.some(
      (criterion, index) => criterion.criterion !== expectedCriteria[index],
    )
  ) {
    return fail("评审没有逐条原样使用服务端评分标准。");
  }

  const results = criteria.map((criterion) => criterion.result);
  const expectedOverall = results.every((result) => result === "met")
    ? "correct"
    : results.every((result) => result === "missing")
      ? "incorrect"
      : "partial";
  if (reviewData.overall !== expectedOverall) {
    return fail(
      `总体结论 ${reviewData.overall} 与逐条结果推导出的 ${expectedOverall} 不一致。`,
    );
  }
  if (reviewData.feedback.trim().length < 12) {
    return fail("总体反馈过短，不能认为给出了具体反馈。");
  }
  if (reviewData.nextStep.trim().length < 8) {
    return fail("下一步建议过短，不能认为可执行。");
  }
  if (criteria.some((criterion) => criterion.learningPlan.trim().length < 8)) {
    return fail("存在过短或空泛的学习计划，不能认为有针对性的下一步。");
  }
  if (requireReferenceAnswer) {
    const referenceAnswer = reviewData.referenceAnswer;
    if (referenceAnswer === undefined || referenceAnswer.trim().length < 40) {
      return fail("参考作答过短或缺失，不能认为给出了完整的参考作答。");
    }
  }
  return pass(
    `评审包含 ${criteria.length} 条逐条反馈、可执行的下一步和逐条学习计划。`,
  );
}

function assertFocusLessonOutput(output: string): GradingResult {
  const text = output.trim();
  const withoutCode = text.replace(/```[\s\S]*?```/g, "");
  const failures: string[] = [];

  if (text.length < 200) {
    failures.push(`微课过短（${text.length} 字符，至少 200）`);
  }
  for (const heading of ["学习目标", "核心讲解", "例子", "小练习"]) {
    if (!new RegExp(`^##\\s+${heading}\\s*$`, "m").test(text)) {
      failures.push(`缺少“${heading}”标题`);
    }
  }
  if (/<\s*(script|iframe|img)\b/i.test(withoutCode)) {
    failures.push("包含原始 script、iframe 或 img 标签");
  }
  if (/!\[[^\]]*\]\([^)]*\)/.test(withoutCode)) {
    failures.push("包含 Markdown 图片");
  }

  if (failures.length > 0) {
    return fail(failures.join("；"));
  }
  return pass(
    `微课长度为 ${text.length} 字符，包含学习目标、核心讲解、例子和小练习四个部分，且没有原始 HTML、脚本或图片。`,
  );
}

function assertExampleOutput(output: string): GradingResult {
  const text = output.trim();
  const withoutCode = text.replace(/```[\s\S]*?```/g, "");
  const failures: string[] = [];

  if (text.length < 400) {
    failures.push(`示例过短（${text.length} 字符，至少 400）`);
  }
  for (const heading of ["完整示例", "推理过程", "常见错误", "对照评分标准"]) {
    if (!new RegExp(`^##\\s+${heading}\\s*$`, "m").test(text)) {
      failures.push(`缺少“${heading}”标题`);
    }
  }
  if (/<\s*(script|iframe|img)\b/i.test(withoutCode)) {
    failures.push("包含原始 script、iframe 或 img 标签");
  }
  if (/!\[[^\]]*\]\([^)]*\)/.test(withoutCode)) {
    failures.push("包含 Markdown 图片");
  }

  if (failures.length > 0) {
    return fail(failures.join("；"));
  }
  return pass(
    `示例长度为 ${text.length} 字符，包含完整示例、推理过程、常见错误和对照评分标准四个部分，且没有原始 HTML、脚本或图片。`,
  );
}

function assertJobAnalyzeOutput(
  output: string,
  jobDescriptions: readonly string[],
): GradingResult {
  let parsed: unknown;
  try {
    parsed = parseJsonOutput(output);
  } catch (error) {
    return fail(
      `岗位分析输出不是合法 JSON：${error instanceof Error ? error.message : "解析失败"}`,
    );
  }

  const analysis = jobAnalysisDraftSchema.safeParse(parsed);
  if (!analysis.success) {
    return fail(`岗位分析未通过共享契约校验：${issuesFrom(analysis.error)}`);
  }

  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  const normalizedDescriptions = jobDescriptions.map(normalize);
  const failures: string[] = [];
  analysis.data.problems.forEach((problem, problemIndex) => {
    problem.evidence.forEach((evidence, evidenceIndex) => {
      if (evidence.jobIndex >= jobDescriptions.length) {
        failures.push(
          `problems.${problemIndex}.evidence.${evidenceIndex}.jobIndex 越界`,
        );
        return;
      }
      const quote = normalize(evidence.quote);
      if (!normalizedDescriptions[evidence.jobIndex]?.includes(quote)) {
        failures.push(
          `problems.${problemIndex}.evidence.${evidenceIndex}.quote 不是岗位描述 ${evidence.jobIndex + 1} 的原文`,
        );
      }
    });
  });

  if (failures.length > 0) {
    return fail(failures.join("；"));
  }
  return pass(
    `岗位分析包含 ${analysis.data.problems.length} 个问题，所有证据都来自给定岗位描述。`,
  );
}

function assertGlossaryOutput(
  output: string,
  requiredTerms: readonly string[] = [],
): GradingResult {
  let parsed: unknown;
  try {
    parsed = parseJsonOutput(output);
  } catch (error) {
    return fail(
      `关键词表输出不是合法 JSON：${error instanceof Error ? error.message : "解析失败"}`,
    );
  }

  const glossary = glossaryTermsSchema.safeParse(parsed);
  if (!glossary.success) {
    return fail(`关键词表未通过共享契约校验：${issuesFrom(glossary.error)}`);
  }

  const terms = glossary.data.terms;
  const normalized = terms.map((item) => item.term.toLowerCase());
  const missing = requiredTerms.filter(
    (required) => !normalized.some((term) => term.includes(required.toLowerCase())),
  );
  if (missing.length > 0) {
    return fail(`关键词表缺少必需术语：${missing.join("、")}。`);
  }

  return pass(
    `关键词表包含 ${terms.length} 个去重关键词，术语、说明、作用和解决的问题均通过结构校验。`,
  );
}

export function createDeterministicAssertion(
  scenario: EvalScenario,
): (output: string) => GradingResult {
  switch (scenario.kind) {
    case "outline":
      return assertOutlineOutput;
    case "explain":
      return assertExplanationOutput;
    case "check.define":
      return assertCheckDraftOutput;
    case "review": {
      const criteria = scenario.input.criteria;
      return (output) => assertReviewOutput(output, criteria, true);
    }
    case "task.define":
      return assertTaskDraftOutput;
    case "task.review": {
      const criteria = scenario.input.criteria;
      return (output) => assertReviewOutput(output, criteria, false);
    }
    case "focus":
      return assertFocusLessonOutput;
    case "task-focus":
      return assertFocusLessonOutput;
    case "example":
      return assertExampleOutput;
    case "glossary":
      return (output) => assertGlossaryOutput(output, scenario.requiredTerms);
    case "job.analyze":
      return (output) =>
        assertJobAnalyzeOutput(output, scenario.input.jobDescriptions);
  }
}
