import type { CreateCourseInput } from "../../src/shared/index.js";
import type { ChatContextInput } from "../../src/server/ai/context-builder.js";
import type {
  ChatResult,
  DefineCheckInput,
  DefineCheckResult,
  DefineTaskInput,
  DefineTaskResult,
  ExampleInput,
  ExampleResult,
  ExplainInput,
  ExplainResult,
  FocusLessonInput,
  FocusLessonResult,
  GlossaryGenerationResult,
  GlossaryInput,
  JobAnalyzeInput,
  JobAnalyzeResult,
  OutlineResult,
  TaskFocusLessonInput,
  TutorAI,
} from "../../src/server/ai/tutor-ai.js";
import { makeCourse } from "./fixtures.js";

export interface FakeOutlineCall {
  readonly input: CreateCourseInput;
  readonly signal?: AbortSignal;
}

export function makeOutlineResult(): OutlineResult {
  return {
    outline: makeCourse().outline,
    meta: { model: "fake-model", promptId: "outline", promptVersion: "1" },
  };
}

export class FakeTutorAI implements TutorAI {
  readonly outlineCalls: FakeOutlineCall[] = [];
  readonly explainCalls: Array<{
    readonly input: ExplainInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly chatCalls: Array<{
    readonly input: ChatContextInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly defineCheckCalls: Array<{
    readonly input: DefineCheckInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly defineTaskCalls: Array<{
    readonly input: DefineTaskInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly exampleCalls: Array<{
    readonly input: ExampleInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly focusLessonCalls: Array<{
    readonly input: FocusLessonInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly taskFocusLessonCalls: Array<{
    readonly input: TaskFocusLessonInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly glossaryCalls: Array<{
    readonly input: GlossaryInput;
    readonly signal?: AbortSignal;
  }> = [];
  readonly jobAnalyzeCalls: Array<{
    readonly input: JobAnalyzeInput;
    readonly signal?: AbortSignal;
  }> = [];

  constructor(
    private readonly outlineHandler?: (
      input: CreateCourseInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<OutlineResult>,
    private readonly explainHandler?: (
      input: ExplainInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<ExplainResult>,
    private readonly chatHandler?: (
      input: ChatContextInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<ChatResult>,
    private readonly defineCheckHandler?: (
      input: DefineCheckInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<DefineCheckResult>,
    private readonly focusLessonHandler?: (
      input: FocusLessonInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<FocusLessonResult>,
    private readonly glossaryHandler?: (
      input: GlossaryInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<GlossaryGenerationResult>,
    private readonly defineTaskHandler?: (
      input: DefineTaskInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<DefineTaskResult>,
    private readonly exampleHandler?: (
      input: ExampleInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<ExampleResult>,
    private readonly taskFocusLessonHandler?: (
      input: TaskFocusLessonInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<FocusLessonResult>,
    private readonly jobAnalyzeHandler?: (
      input: JobAnalyzeInput,
      options?: { readonly signal?: AbortSignal },
    ) => Promise<JobAnalyzeResult>,
  ) {}

  async outline(
    input: CreateCourseInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<OutlineResult> {
    this.outlineCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (this.outlineHandler) return this.outlineHandler(input, options);
    return makeOutlineResult();
  }

  async explain(
    input: ExplainInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<ExplainResult> {
    this.explainCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.explainHandler) {
      throw new Error("FakeTutorAI explain handler is not configured");
    }
    return this.explainHandler(input, options);
  }

  async chat(
    input: ChatContextInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<ChatResult> {
    this.chatCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.chatHandler) {
      throw new Error("FakeTutorAI chat handler is not configured");
    }
    return this.chatHandler(input, options);
  }

  async defineCheck(
    input: DefineCheckInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<DefineCheckResult> {
    this.defineCheckCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.defineCheckHandler) {
      throw new Error("FakeTutorAI defineCheck handler is not configured");
    }
    return this.defineCheckHandler(input, options);
  }

  async focusLesson(
    input: FocusLessonInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<FocusLessonResult> {
    this.focusLessonCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.focusLessonHandler) {
      throw new Error("FakeTutorAI focusLesson handler is not configured");
    }
    return this.focusLessonHandler(input, options);
  }

  async taskFocusLesson(
    input: TaskFocusLessonInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<FocusLessonResult> {
    this.taskFocusLessonCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.taskFocusLessonHandler) {
      throw new Error("FakeTutorAI taskFocusLesson handler is not configured");
    }
    return this.taskFocusLessonHandler(input, options);
  }

  async defineTask(
    input: DefineTaskInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<DefineTaskResult> {
    this.defineTaskCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.defineTaskHandler) {
      throw new Error("FakeTutorAI defineTask handler is not configured");
    }
    return this.defineTaskHandler(input, options);
  }

  async example(
    input: ExampleInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<ExampleResult> {
    this.exampleCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.exampleHandler) {
      throw new Error("FakeTutorAI example handler is not configured");
    }
    return this.exampleHandler(input, options);
  }

  async glossary(
    input: GlossaryInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<GlossaryGenerationResult> {
    this.glossaryCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.glossaryHandler) {
      throw new Error("FakeTutorAI glossary handler is not configured");
    }
    return this.glossaryHandler(input, options);
  }

  async jobAnalyze(
    input: JobAnalyzeInput,
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<JobAnalyzeResult> {
    this.jobAnalyzeCalls.push({
      input,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    if (!this.jobAnalyzeHandler) {
      throw new Error("FakeTutorAI jobAnalyze handler is not configured");
    }
    return this.jobAnalyzeHandler(input, options);
  }
}
