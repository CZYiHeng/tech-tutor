import {
  MODEL_NOT_CONFIGURED_MESSAGE,
  UNIT_KINDS,
  checkDefinitionSchema,
  focusLessonModeSchema,
  glossaryTermsSchema,
  jobAnalysisDraftSchema,
  jobDescriptionsSchema,
  learnerLevelSchema,
  learnerProfileSchema,
  outlineSchema,
  reviewCriterionResultSchema,
  reviewLearningPlanSchema,
  taskDraftSchema,
  taskSpecSchema,
  technologySchema,
  unitKindSchema,
  type CreateCourseInput,
  type GenerationMeta,
  type GlossaryTerms,
  type JobAnalysisDraft,
  type Outline,
  type OutlineSection,
  type TaskDraft,
} from "../../shared/index.js";
import { z } from "zod";
import { extractJsonObject } from "./json.js";
import {
  chatContextInputSchema,
  createContextBuilder,
  type ChatContextInput,
  type ContextBuilder,
} from "./context-builder.js";
import { ModelError, type ModelRunner } from "./model-runner.js";
import {
  effectivePromptRef,
  type PromptRegistry,
  type PromptVersionRef,
  requirePromptFile,
} from "./prompt-registry.js";
import {
  createGenerationMeta,
  type AiUseCaseRegistry,
  type PromptBackedAiUseCase,
} from "./use-case-registry.js";

export const OUTLINE_PROMPT: PromptVersionRef = { id: "outline", version: "1" };
export const EXPLAIN_PROMPT: PromptVersionRef = { id: "explain", version: "1" };
export const CHAT_PROMPT: PromptVersionRef = { id: "chat", version: "1" };
export const CHECK_DEFINE_PROMPT: PromptVersionRef = {
  id: "check.define",
  version: "1",
};
export const TASK_DEFINE_PROMPT: PromptVersionRef = {
  id: "task.define",
  version: "1",
};
export const EXAMPLE_PROMPT: PromptVersionRef = {
  id: "example",
  version: "1",
};
export const FOCUS_LESSON_PROMPT: PromptVersionRef = {
  id: "focus.lesson",
  version: "1",
};
export const TASK_FOCUS_LESSON_PROMPT: PromptVersionRef = {
  id: "task.focus.lesson",
  version: "1",
};
export const GLOSSARY_PROMPT: PromptVersionRef = {
  id: "glossary",
  version: "1",
};
export const JOB_ANALYZE_PROMPT: PromptVersionRef = {
  id: "job.analyze",
  version: "1",
};

// 用例收到的是已经归一化的输入（goal 一定存在）；原始 HTTP 输入由 createCourseInputSchema 补默认值。
const outlineInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
  })
  .strict();

export const outlineUseCase: PromptBackedAiUseCase<CreateCourseInput, Outline> = {
  id: "outline",
  version: "1",
  prompt: OUTLINE_PROMPT,
  inputSchema: outlineInputSchema,
  outputSchema: outlineSchema,
};

const explainInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
    outline: outlineSchema,
    unit: unitKindSchema,
  })
  .strict();

export type ExplainInput = z.infer<typeof explainInputSchema>;

export const explainUseCase: PromptBackedAiUseCase<ExplainInput, string> = {
  id: "explain",
  version: "1",
  prompt: EXPLAIN_PROMPT,
  inputSchema: explainInputSchema,
  outputSchema: z.string().min(1).max(60000),
};

export const chatUseCase: PromptBackedAiUseCase<ChatContextInput, string> = {
  id: "chat",
  version: "1",
  prompt: CHAT_PROMPT,
  inputSchema: chatContextInputSchema,
  outputSchema: z.string().min(1).max(60000),
};

const checkDefineInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
    outline: outlineSchema,
    unit: unitKindSchema,
    explanation: z.string().min(1).max(60000),
  })
  .strict();

const checkDraftSchema = checkDefinitionSchema.omit({ checkId: true }).strip();

export type DefineCheckInput = z.infer<typeof checkDefineInputSchema>;
export type CheckDraft = z.infer<typeof checkDraftSchema>;

export const checkDefineUseCase: PromptBackedAiUseCase<
  DefineCheckInput,
  CheckDraft
> = {
  id: "check.define",
  version: "1",
  prompt: CHECK_DEFINE_PROMPT,
  inputSchema: checkDefineInputSchema,
  outputSchema: checkDraftSchema,
};

const taskDefineInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
    outline: outlineSchema,
    unit: unitKindSchema,
    explanation: z.string().min(1).max(60000),
  })
  .strict();

export type DefineTaskInput = z.infer<typeof taskDefineInputSchema>;

export const taskDefineUseCase: PromptBackedAiUseCase<
  DefineTaskInput,
  TaskDraft
> = {
  id: "task.define",
  version: "1",
  prompt: TASK_DEFINE_PROMPT,
  inputSchema: taskDefineInputSchema,
  outputSchema: taskDraftSchema,
};

const exampleTaskSchema = taskSpecSchema
  .omit({ taskId: true })
  .strict();

const exampleInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
    outline: outlineSchema,
    unit: unitKindSchema,
    explanation: z.string().min(1).max(60000),
    task: exampleTaskSchema,
  })
  .strict();

export type ExampleInput = z.infer<typeof exampleInputSchema>;

export const exampleUseCase: PromptBackedAiUseCase<ExampleInput, string> = {
  id: "example",
  version: "1",
  prompt: EXAMPLE_PROMPT,
  inputSchema: exampleInputSchema,
  outputSchema: z.string().trim().min(1).max(60000),
};

const focusLessonInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
    outline: outlineSchema,
    unit: unitKindSchema,
    explanation: z.string().min(1).max(60000),
    question: z.string().trim().min(1).max(1000),
    submission: z.string().trim().min(1).max(8000),
    criterion: z.string().trim().min(1).max(300),
    result: reviewCriterionResultSchema,
    evidence: z.string().trim().min(1).max(2000),
    comment: z.string().trim().min(1).max(2000),
    learningPlan: reviewLearningPlanSchema,
    mode: focusLessonModeSchema,
  })
  .strict();

export type FocusLessonInput = z.infer<typeof focusLessonInputSchema>;

export const focusLessonUseCase: PromptBackedAiUseCase<
  FocusLessonInput,
  string
> = {
  id: "focus.lesson",
  version: "1",
  prompt: FOCUS_LESSON_PROMPT,
  inputSchema: focusLessonInputSchema,
  outputSchema: z.string().trim().min(1).max(60000),
};

const taskFocusLessonInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
    outline: outlineSchema,
    unit: unitKindSchema,
    explanation: z.string().min(1).max(60000),
    task: taskSpecSchema.omit({ taskId: true }),
    submission: z.string().trim().min(1).max(12000),
    criterion: z.string().trim().min(1).max(300),
    result: reviewCriterionResultSchema,
    evidence: z.string().trim().min(1).max(2000),
    comment: z.string().trim().min(1).max(2000),
    learningPlan: reviewLearningPlanSchema,
    mode: focusLessonModeSchema,
  })
  .strict();

export type TaskFocusLessonInput = z.infer<typeof taskFocusLessonInputSchema>;

export const taskFocusLessonUseCase: PromptBackedAiUseCase<
  TaskFocusLessonInput,
  string
> = {
  id: "task.focus.lesson",
  version: "1",
  prompt: TASK_FOCUS_LESSON_PROMPT,
  inputSchema: taskFocusLessonInputSchema,
  outputSchema: z.string().trim().min(1).max(60000),
};

const glossaryUnitInputSchema = z
  .object({
    unitId: unitKindSchema,
    explanation: z.string().min(1).max(8000).nullable(),
  })
  .strict();

const glossaryInputSchema = z
  .object({
    technology: technologySchema,
    profile: learnerProfileSchema.extend({
      goal: z.string().trim().max(500, "学习目标过长"),
    }),
    outline: outlineSchema,
    units: z.array(glossaryUnitInputSchema).length(UNIT_KINDS.length),
  })
  .strict()
  .superRefine((value, ctx) => {
    value.units.forEach((unit, index) => {
      if (unit.unitId !== UNIT_KINDS[index]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["units", index, "unitId"],
          message: `第 ${index + 1} 个关键词表单元必须是 ${UNIT_KINDS[index]}`,
        });
      }
    });
  });

export type GlossaryInput = z.infer<typeof glossaryInputSchema>;

export const glossaryUseCase: PromptBackedAiUseCase<
  GlossaryInput,
  GlossaryTerms
> = {
  id: "glossary",
  version: "1",
  prompt: GLOSSARY_PROMPT,
  inputSchema: glossaryInputSchema,
  outputSchema: glossaryTermsSchema,
};

const jobAnalyzeInputSchema = z
  .object({
    jobDescriptions: jobDescriptionsSchema,
    level: learnerLevelSchema,
  })
  .strict();

export type JobAnalyzeInput = z.infer<typeof jobAnalyzeInputSchema>;

export const jobAnalyzeUseCase: PromptBackedAiUseCase<
  JobAnalyzeInput,
  JobAnalysisDraft
> = {
  id: "job.analyze",
  version: "1",
  prompt: JOB_ANALYZE_PROMPT,
  inputSchema: jobAnalyzeInputSchema,
  outputSchema: jobAnalysisDraftSchema,
};

export interface OutlineResult {
  readonly outline: Outline;
  readonly meta: GenerationMeta;
}

export interface ExplainResult {
  readonly meta: GenerationMeta;
  readonly chunks: AsyncIterable<string>;
}

export interface ChatResult {
  readonly meta: GenerationMeta;
  readonly chunks: AsyncIterable<string>;
}

export interface DefineCheckResult {
  readonly draft: CheckDraft;
  readonly meta: GenerationMeta;
}

export interface DefineTaskResult {
  readonly draft: TaskDraft;
  readonly meta: GenerationMeta;
}

export interface FocusLessonResult {
  readonly meta: GenerationMeta;
  readonly chunks: AsyncIterable<string>;
}

export interface ExampleResult {
  readonly meta: GenerationMeta;
  readonly chunks: AsyncIterable<string>;
}

export interface GlossaryGenerationResult {
  readonly meta: GenerationMeta;
  readonly glossary: GlossaryTerms;
}

export interface JobAnalyzeResult {
  readonly meta: GenerationMeta;
  readonly draft: JobAnalysisDraft;
}

export interface TutorAI {
  outline(
    input: CreateCourseInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<OutlineResult>;
  explain(
    input: ExplainInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ExplainResult>;
  chat(
    input: ChatContextInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ChatResult>;
  defineCheck(
    input: DefineCheckInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<DefineCheckResult>;
  defineTask(
    input: DefineTaskInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<DefineTaskResult>;
  example(
    input: ExampleInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ExampleResult>;
  focusLesson(
    input: FocusLessonInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<FocusLessonResult>;
  taskFocusLesson(
    input: TaskFocusLessonInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<FocusLessonResult>;
  glossary(
    input: GlossaryInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<GlossaryGenerationResult>;
  jobAnalyze(
    input: JobAnalyzeInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<JobAnalyzeResult>;
}

export interface TutorAIOptions {
  readonly modelRunner: ModelRunner;
  readonly prompts: PromptRegistry;
  readonly useCases?: AiUseCaseRegistry;
  readonly contextBuilder?: ContextBuilder;
}

export class OutlineGenerationError extends Error {
  readonly code = "outline_invalid";
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super("模型返回的课程大纲不符合要求，请重试。");
    this.name = "OutlineGenerationError";
    this.issues = issues;
  }
}

export class JobAnalysisError extends Error {
  readonly code = "job_analysis_invalid";
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super("模型返回的岗位分析不符合要求，请重试。");
    this.name = "JobAnalysisError";
    this.issues = issues;
  }
}

export function createUnavailableTutorAI(): TutorAI {
  return {
    async outline() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async explain() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async chat() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async defineCheck() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async defineTask() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async example() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async focusLesson() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async taskFocusLesson() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async glossary() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
    async jobAnalyze() {
      throw new ModelError("not_configured", MODEL_NOT_CONFIGURED_MESSAGE);
    },
  };
}

function formatValidationIssues(issues: readonly string[]): string {
  return issues.map((issue) => `- ${issue}`).join("\n");
}

function outlineInputMessage(input: CreateCourseInput): string {
  return [
    "请为下面的学习请求设计课程大纲。",
    "",
    "输入（JSON）：",
    JSON.stringify(input, null, 2),
    "",
    "只返回系统规则规定的 JSON 对象。",
  ].join("\n");
}

function explainInputMessage(input: ExplainInput, unit: OutlineSection): string {
  const payload = {
    technology: input.technology,
    profile: input.profile,
    outline: input.outline,
    unit,
  };
  return [
    "请为当前单元写讲解。",
    "",
    "输入（JSON）：",
    JSON.stringify(payload, null, 2),
    "",
    "只输出当前单元的 Markdown 讲解。",
  ].join("\n");
}

function checkDefineInputMessage(
  input: DefineCheckInput,
  unit: OutlineSection,
): string {
  return [
    "请为当前单元设计一个自检。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        technology: input.technology,
        profile: input.profile,
        outline: input.outline,
        unit,
        explanation: input.explanation,
      },
      null,
      2,
    ),
    "",
    "只返回系统规则规定的 JSON 对象。",
  ].join("\n");
}

function taskDefineInputMessage(
  input: DefineTaskInput,
  unit: OutlineSection,
): string {
  return [
    "请为当前单元设计一份设计文档任务。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        technology: input.technology,
        profile: input.profile,
        outline: input.outline,
        unit,
        explanation: input.explanation,
      },
      null,
      2,
    ),
    "",
    "只返回系统规则规定的 JSON 对象。",
  ].join("\n");
}

function exampleInputMessage(
  input: ExampleInput,
  unit: OutlineSection,
): string {
  return [
    "请为当前单元的设计文档任务写一份完整示例。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        technology: input.technology,
        profile: input.profile,
        outline: input.outline,
        unit,
        explanation: input.explanation,
        task: input.task,
      },
      null,
      2,
    ),
    "",
    "只输出系统规则规定的 Markdown 示例。",
  ].join("\n");
}

function focusLessonInputMessage(
  input: FocusLessonInput,
  unit: OutlineSection,
): string {
  return [
    "请根据下面的自检反馈写一节针对性微课。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        technology: input.technology,
        profile: input.profile,
        outline: input.outline,
        unit,
        mode: input.mode,
        explanation: input.explanation,
        question: input.question,
        submission: input.submission,
        criterion: input.criterion,
        result: input.result,
        evidence: input.evidence,
        comment: input.comment,
        learningPlan: input.learningPlan,
      },
      null,
      2,
    ),
  ].join("\n");
}

function taskFocusLessonInputMessage(
  input: TaskFocusLessonInput,
  unit: OutlineSection,
): string {
  return [
    "请根据下面的设计文档任务评审反馈写一节针对性微课。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        technology: input.technology,
        profile: input.profile,
        outline: input.outline,
        unit,
        mode: input.mode,
        explanation: input.explanation,
        task: input.task,
        submission: input.submission,
        criterion: input.criterion,
        result: input.result,
        evidence: input.evidence,
        comment: input.comment,
        learningPlan: input.learningPlan,
      },
      null,
      2,
    ),
  ].join("\n");
}

function glossaryInputMessage(input: GlossaryInput): string {
  return [
    "请为下面的课程整理一份课程级关键词表。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        technology: input.technology,
        profile: input.profile,
        outline: input.outline,
        units: input.units,
      },
      null,
      2,
    ),
    "",
    "只返回系统规则规定的 JSON 对象。",
  ].join("\n");
}

function jobAnalyzeInputMessage(input: JobAnalyzeInput): string {
  return [
    "请分析下面的岗位描述，提炼岗位要解决的问题和学习目标。",
    "",
    "输入（JSON）：",
    JSON.stringify(
      {
        level: input.level,
        jobDescriptions: input.jobDescriptions,
      },
      null,
      2,
    ),
    "",
    "只返回系统规则规定的 JSON 对象。",
  ].join("\n");
}

type OutlineParseResult =
  | { readonly ok: true; readonly outline: Outline }
  | { readonly ok: false; readonly issues: string[] };

function parseOutlineText(raw: string): OutlineParseResult {
  const jsonText = extractJsonObject(raw);
  if (jsonText === null) {
    return { ok: false, issues: ["输出中没有找到完整的 JSON 对象。"] };
  }

  let json: unknown;
  try {
    json = JSON.parse(jsonText);
  } catch (error) {
    return {
      ok: false,
      issues: [`JSON 无法解析：${error instanceof Error ? error.message : "未知解析错误"}`],
    };
  }

  const parsed = outlineSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      ),
    };
  }
  return { ok: true, outline: parsed.data };
}

function parseCheckDraft(raw: string): CheckDraft {
  const jsonText = extractJsonObject(raw);
  if (jsonText === null) {
    throw new ModelError("invalid_response", "模型返回的自检定义不符合要求。");
  }

  let json: unknown;
  try {
    json = JSON.parse(jsonText);
  } catch {
    throw new ModelError("invalid_response", "模型返回的自检定义不符合要求。");
  }

  const parsed = checkDraftSchema.safeParse(json);
  if (!parsed.success) {
    throw new ModelError("invalid_response", "模型返回的自检定义不符合要求。");
  }
  return parsed.data;
}

function parseTaskDraft(raw: string): TaskDraft {
  const jsonText = extractJsonObject(raw);
  if (jsonText === null) {
    throw new ModelError("invalid_response", "模型返回的设计文档任务不符合要求。");
  }

  let json: unknown;
  try {
    json = JSON.parse(jsonText);
  } catch {
    throw new ModelError("invalid_response", "模型返回的设计文档任务不符合要求。");
  }

  const parsed = taskDraftSchema.safeParse(json);
  if (!parsed.success) {
    throw new ModelError("invalid_response", "模型返回的设计文档任务不符合要求。");
  }
  return parsed.data;
}

function parseGlossaryTerms(raw: string): GlossaryTerms {
  const jsonText = extractJsonObject(raw);
  if (jsonText === null) {
    throw new ModelError("invalid_response", "模型返回的关键词表不符合要求。");
  }

  let json: unknown;
  try {
    json = JSON.parse(jsonText);
  } catch {
    throw new ModelError("invalid_response", "模型返回的关键词表不符合要求。");
  }

  const parsed = glossaryTermsSchema.safeParse(json);
  if (!parsed.success) {
    throw new ModelError("invalid_response", "模型返回的关键词表不符合要求。");
  }
  return parsed.data;
}

type JobAnalysisParseResult =
  | { readonly ok: true; readonly draft: JobAnalysisDraft }
  | { readonly ok: false; readonly issues: string[] };

function normalizeQuoteText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function jobAnalysisEvidenceIssues(
  draft: JobAnalysisDraft,
  jobDescriptions: readonly string[],
): string[] {
  const issues: string[] = [];
  const normalizedDescriptions = jobDescriptions.map(normalizeQuoteText);

  draft.problems.forEach((problem, problemIndex) => {
    problem.evidence.forEach((evidence, evidenceIndex) => {
      const path = `problems.${problemIndex}.evidence.${evidenceIndex}`;
      if (evidence.jobIndex >= jobDescriptions.length) {
        issues.push(
          `${path}.jobIndex: 超出输入的岗位描述数量（共 ${jobDescriptions.length} 份，下标从 0 开始）`,
        );
        return;
      }
      const quote = normalizeQuoteText(evidence.quote);
      if (!normalizedDescriptions[evidence.jobIndex]?.includes(quote)) {
        issues.push(
          `${path}.quote: 不是岗位描述 ${evidence.jobIndex + 1} 中的原文`,
        );
      }
    });
  });

  return issues;
}

function parseJobAnalysisDraft(
  raw: string,
  jobDescriptions: readonly string[],
): JobAnalysisParseResult {
  const jsonText = extractJsonObject(raw);
  if (jsonText === null) {
    return { ok: false, issues: ["输出中没有找到完整的 JSON 对象。"] };
  }

  let json: unknown;
  try {
    json = JSON.parse(jsonText);
  } catch (error) {
    return {
      ok: false,
      issues: [`JSON 无法解析：${error instanceof Error ? error.message : "未知解析错误"}`],
    };
  }

  const parsed = jobAnalysisDraftSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      ),
    };
  }

  const evidenceIssues = jobAnalysisEvidenceIssues(
    parsed.data,
    jobDescriptions,
  );
  if (evidenceIssues.length > 0) {
    return { ok: false, issues: evidenceIssues };
  }
  return { ok: true, draft: parsed.data };
}

/**
 * 创建 AI 生成用例入口，当前实现大纲、讲解、追问和自检定义；评审由 RubricReviewer 提供。
 * 创建时校验所有被引用的提示词，每次生成开始时再读取当前生效版本，
 * 因此界面保存或回滚提示词后，新的生成立即使用新内容。
 */
export function createTutorAI({
  modelRunner,
  prompts,
  useCases,
  contextBuilder = createContextBuilder(),
}: TutorAIOptions): TutorAI {
  const requiredPrompts: Array<[PromptVersionRef, readonly string[]]> = [
    [OUTLINE_PROMPT, ["system.md", "repair.md"]],
    [EXPLAIN_PROMPT, ["system.md"]],
    [CHAT_PROMPT, ["system.md"]],
    [CHECK_DEFINE_PROMPT, ["system.md"]],
    [TASK_DEFINE_PROMPT, ["system.md"]],
    [EXAMPLE_PROMPT, ["system.md"]],
    [FOCUS_LESSON_PROMPT, ["system.md"]],
    [TASK_FOCUS_LESSON_PROMPT, ["system.md"]],
    [GLOSSARY_PROMPT, ["system.md"]],
    [JOB_ANALYZE_PROMPT, ["system.md", "repair.md"]],
  ];
  for (const [ref, files] of requiredPrompts) {
    const prompt = prompts.get(ref);
    for (const file of files) requirePromptFile(prompt, file);
  }

  function resolvePrompt(ref: PromptVersionRef) {
    const prompt = prompts.get(ref);
    return {
      prompt,
      meta: createGenerationMeta(
        modelRunner.modelId,
        effectivePromptRef(prompt),
      ),
    };
  }

  useCases?.register(outlineUseCase);
  useCases?.register(explainUseCase);
  useCases?.register(chatUseCase);
  useCases?.register(checkDefineUseCase);
  useCases?.register(taskDefineUseCase);
  useCases?.register(exampleUseCase);
  useCases?.register(focusLessonUseCase);
  useCases?.register(taskFocusLessonUseCase);
  useCases?.register(glossaryUseCase);
  useCases?.register(jobAnalyzeUseCase);

  return {
    async outline(input, options = {}) {
      const validatedInput = outlineUseCase.inputSchema.parse(input);
      const inputMessage = outlineInputMessage(validatedInput);
      const { prompt: loadedPrompt, meta } = resolvePrompt(OUTLINE_PROMPT);
      const outlineSystem = requirePromptFile(loadedPrompt, "system.md");
      const outlineRepair = requirePromptFile(loadedPrompt, "repair.md");
      const firstRaw = await modelRunner.generate(
        [
          { role: "system", content: outlineSystem },
          { role: "user", content: inputMessage },
        ],
        { signal: options.signal },
      );

      const first = parseOutlineText(firstRaw);
      if (first.ok) {
        return { outline: first.outline, meta };
      }

      const repairSystem = `${outlineSystem}\n\n${outlineRepair}`;
      const repairedRaw = await modelRunner.generate(
        [
          { role: "system", content: repairSystem },
          { role: "user", content: inputMessage },
          { role: "assistant", content: firstRaw },
          {
            role: "user",
            content: [
              "上一次输出未通过校验。具体错误：",
              formatValidationIssues(first.issues),
              "",
              "请只返回修正后的完整 JSON 对象。",
            ].join("\n"),
          },
        ],
        { signal: options.signal },
      );

      const repaired = parseOutlineText(repairedRaw);
      if (repaired.ok) {
        return { outline: repaired.outline, meta };
      }

      throw new OutlineGenerationError(repaired.issues);
    },

    async explain(input, options = {}) {
      const validatedInput = explainUseCase.inputSchema.parse(input);
      const unitSection = validatedInput.outline.sections.find(
        (section) => section.kind === validatedInput.unit,
      );
      if (!unitSection) {
        throw new ModelError("invalid_request", "课程大纲缺少当前单元。");
      }
      const { prompt: loadedPrompt, meta } = resolvePrompt(EXPLAIN_PROMPT);
      const explainSystem = requirePromptFile(loadedPrompt, "system.md");

      return {
        meta,
        chunks: modelRunner.stream(
          [
            { role: "system", content: explainSystem },
            {
              role: "user",
              content: explainInputMessage(validatedInput, unitSection),
            },
          ],
          { signal: options.signal },
        ),
      };
    },

    async chat(input, options = {}) {
      const validatedInput = chatUseCase.inputSchema.parse(input);
      const { prompt: loadedPrompt, meta } = resolvePrompt(CHAT_PROMPT);
      const chatSystem = requirePromptFile(loadedPrompt, "system.md");
      return {
        meta,
        chunks: modelRunner.stream(
          [
            { role: "system", content: chatSystem },
            ...contextBuilder.buildChatMessages(validatedInput),
          ],
          { signal: options.signal },
        ),
      };
    },

    async defineCheck(input, options = {}) {
      const validatedInput = checkDefineUseCase.inputSchema.parse(input);
      const unitSection = validatedInput.outline.sections.find(
        (section) => section.kind === validatedInput.unit,
      );
      if (!unitSection) {
        throw new ModelError("invalid_request", "课程大纲缺少当前单元。");
      }
      const { prompt: loadedPrompt, meta } = resolvePrompt(CHECK_DEFINE_PROMPT);
      const checkDefineSystem = requirePromptFile(loadedPrompt, "system.md");

      const raw = await modelRunner.generate(
        [
          { role: "system", content: checkDefineSystem },
          {
            role: "user",
            content: checkDefineInputMessage(validatedInput, unitSection),
          },
        ],
        { signal: options.signal },
      );

      return { draft: parseCheckDraft(raw), meta };
    },

    async defineTask(input, options = {}) {
      const validatedInput = taskDefineUseCase.inputSchema.parse(input);
      const unitSection = validatedInput.outline.sections.find(
        (section) => section.kind === validatedInput.unit,
      );
      if (!unitSection) {
        throw new ModelError("invalid_request", "课程大纲缺少当前单元。");
      }
      const { prompt: loadedPrompt, meta } = resolvePrompt(TASK_DEFINE_PROMPT);
      const taskDefineSystem = requirePromptFile(loadedPrompt, "system.md");

      const raw = await modelRunner.generate(
        [
          { role: "system", content: taskDefineSystem },
          {
            role: "user",
            content: taskDefineInputMessage(validatedInput, unitSection),
          },
        ],
        { signal: options.signal },
      );

      return { draft: parseTaskDraft(raw), meta };
    },

    async example(input, options = {}) {
      const validatedInput = exampleUseCase.inputSchema.parse(input);
      const unitSection = validatedInput.outline.sections.find(
        (section) => section.kind === validatedInput.unit,
      );
      if (!unitSection) {
        throw new ModelError("invalid_request", "课程大纲缺少当前单元。");
      }
      const { prompt: loadedPrompt, meta } = resolvePrompt(EXAMPLE_PROMPT);
      const exampleSystem = requirePromptFile(loadedPrompt, "system.md");

      return {
        meta,
        chunks: modelRunner.stream(
          [
            { role: "system", content: exampleSystem },
            {
              role: "user",
              content: exampleInputMessage(validatedInput, unitSection),
            },
          ],
          { signal: options.signal },
        ),
      };
    },

    async focusLesson(input, options = {}) {
      const validatedInput = focusLessonUseCase.inputSchema.parse(input);
      const unitSection = validatedInput.outline.sections.find(
        (section) => section.kind === validatedInput.unit,
      );
      if (!unitSection) {
        throw new ModelError("invalid_request", "课程大纲缺少当前单元。");
      }
      const { prompt: loadedPrompt, meta } = resolvePrompt(FOCUS_LESSON_PROMPT);
      const focusLessonSystem = requirePromptFile(loadedPrompt, "system.md");

      return {
        meta,
        chunks: modelRunner.stream(
          [
            { role: "system", content: focusLessonSystem },
            {
              role: "user",
              content: focusLessonInputMessage(validatedInput, unitSection),
            },
          ],
          { signal: options.signal },
        ),
      };
    },

    async taskFocusLesson(input, options = {}) {
      const validatedInput = taskFocusLessonUseCase.inputSchema.parse(input);
      const unitSection = validatedInput.outline.sections.find(
        (section) => section.kind === validatedInput.unit,
      );
      if (!unitSection) {
        throw new ModelError("invalid_request", "课程大纲缺少当前单元。");
      }
      const { prompt: loadedPrompt, meta } = resolvePrompt(
        TASK_FOCUS_LESSON_PROMPT,
      );
      const taskFocusSystem = requirePromptFile(loadedPrompt, "system.md");

      return {
        meta,
        chunks: modelRunner.stream(
          [
            { role: "system", content: taskFocusSystem },
            {
              role: "user",
              content: taskFocusLessonInputMessage(validatedInput, unitSection),
            },
          ],
          { signal: options.signal },
        ),
      };
    },

    async glossary(input, options = {}) {
      const validatedInput = glossaryUseCase.inputSchema.parse(input);
      const { prompt: loadedPrompt, meta } = resolvePrompt(GLOSSARY_PROMPT);
      const glossarySystem = requirePromptFile(loadedPrompt, "system.md");
      const raw = await modelRunner.generate(
        [
          { role: "system", content: glossarySystem },
          { role: "user", content: glossaryInputMessage(validatedInput) },
        ],
        { signal: options.signal },
      );

      return { glossary: parseGlossaryTerms(raw), meta };
    },

    async jobAnalyze(input, options = {}) {
      const validatedInput = jobAnalyzeUseCase.inputSchema.parse(input);
      const inputMessage = jobAnalyzeInputMessage(validatedInput);
      const { prompt: loadedPrompt, meta } = resolvePrompt(JOB_ANALYZE_PROMPT);
      const analyzeSystem = requirePromptFile(loadedPrompt, "system.md");
      const analyzeRepair = requirePromptFile(loadedPrompt, "repair.md");
      const firstRaw = await modelRunner.generate(
        [
          { role: "system", content: analyzeSystem },
          { role: "user", content: inputMessage },
        ],
        { signal: options.signal },
      );

      const first = parseJobAnalysisDraft(
        firstRaw,
        validatedInput.jobDescriptions,
      );
      if (first.ok) {
        return { draft: first.draft, meta };
      }

      const repairSystem = `${analyzeSystem}\n\n${analyzeRepair}`;
      const repairedRaw = await modelRunner.generate(
        [
          { role: "system", content: repairSystem },
          { role: "user", content: inputMessage },
          { role: "assistant", content: firstRaw },
          {
            role: "user",
            content: [
              "上一次输出未通过校验。具体错误：",
              formatValidationIssues(first.issues),
              "",
              "请只返回修正后的完整 JSON 对象。",
            ].join("\n"),
          },
        ],
        { signal: options.signal },
      );

      const repaired = parseJobAnalysisDraft(
        repairedRaw,
        validatedInput.jobDescriptions,
      );
      if (repaired.ok) {
        return { draft: repaired.draft, meta };
      }

      throw new JobAnalysisError(repaired.issues);
    },
  };
}
