import { randomUUID } from "node:crypto";
import {
  chatEventSchema,
  chatRequestSchema,
  explanationEventSchema,
  focusLessonEventSchema,
  focusLessonRequestSchema,
  glossaryEventSchema,
  type ChatRequest,
  type FocusLessonRequest,
  type LearningEvent,
  type LearningEventOfType,
  type UnitKind,
} from "../../shared/index.js";
import { ModelError } from "../ai/model-runner.js";
import type { TutorAI } from "../ai/tutor-ai.js";
import {
  buildGlossarySource,
  glossarySourceFingerprint,
  latestExplanation,
} from "../glossary-source.js";
import { renderMarkdownToSafeHtml } from "../markdown.js";
import type { CourseStore } from "../store/contracts.js";
import { ServiceError } from "./errors.js";
import { consumeGeneratedText } from "./generated-text.js";
import type { GenerationLock } from "./generation-lock.js";

export interface StreamingHandlers {
  readonly signal?: AbortSignal;
  readonly onStart?: () => void;
  readonly onDelta?: (text: string) => void;
}

export interface ExplanationResult {
  readonly event: LearningEventOfType<"explanation">;
  readonly html: string;
}

export interface ChatTurnResult {
  readonly event: LearningEventOfType<"chat">;
  readonly html: string;
}

export interface FocusLessonResult {
  readonly event: LearningEventOfType<"focus.lesson">;
  readonly html: string;
}

export interface GlossaryResult {
  readonly event: LearningEventOfType<"glossary">;
  readonly created: boolean;
}

export interface LearningService {
  explain(
    courseId: string,
    unitKind: UnitKind,
    handlers?: StreamingHandlers,
  ): Promise<ExplanationResult>;
  chat(
    courseId: string,
    input: ChatRequest,
    handlers?: StreamingHandlers,
  ): Promise<ChatTurnResult>;
  focusLesson(
    courseId: string,
    input: FocusLessonRequest,
    handlers?: StreamingHandlers,
  ): Promise<FocusLessonResult>;
  glossary(
    courseId: string,
    options?: { readonly regenerate?: boolean; readonly signal?: AbortSignal },
  ): Promise<GlossaryResult>;
}

export interface LearningServiceOptions {
  readonly store: CourseStore;
  readonly tutorAI: TutorAI;
  readonly generationLock: GenerationLock;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

function latestGlossary(
  events: readonly LearningEvent[],
): LearningEventOfType<"glossary"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"glossary"> =>
        event.type === "glossary",
    )
    .at(-1);
}

type ReviewAttemptEvent =
  | LearningEventOfType<"check.attempt">
  | LearningEventOfType<"task.attempt">;

function findAttempt(
  events: readonly LearningEvent[],
  attemptId: string,
): ReviewAttemptEvent | undefined {
  return events.find(
    (event): event is ReviewAttemptEvent =>
      (event.type === "check.attempt" || event.type === "task.attempt") &&
      event.id === attemptId,
  );
}

function findDefinition(
  events: readonly LearningEvent[],
  checkId: string,
): LearningEventOfType<"check.definition"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"check.definition"> =>
        event.type === "check.definition" && event.data.checkId === checkId,
    )
    .at(-1);
}

function findTaskDefinition(
  events: readonly LearningEvent[],
  taskId: string,
): LearningEventOfType<"task.definition"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"task.definition"> =>
        event.type === "task.definition" && event.data.taskId === taskId,
    )
    .at(-1);
}

function findFocusLesson(
  events: readonly LearningEvent[],
  attemptId: string,
  criterionIndex: number,
): LearningEventOfType<"focus.lesson"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"focus.lesson"> =>
        event.type === "focus.lesson" &&
        event.data.attemptId === attemptId &&
        event.data.criterionIndex === criterionIndex,
    )
    .at(-1);
}

export function createLearningService({
  store,
  tutorAI,
  generationLock,
  now = () => new Date(),
  newId = () => randomUUID(),
}: LearningServiceOptions): LearningService {
  return {
    async explain(courseId, unitKind, handlers = {}) {
      const { signal } = handlers;
      if (signal?.aborted) {
        throw new ModelError("aborted", "模型请求已取消。");
      }

      const lease = generationLock.tryAcquire(courseId);
      if (!lease) {
        throw new ServiceError(
          "generation_in_progress",
          "课程正在生成内容，请稍后再试。",
        );
      }

      try {
        const course = await store.readCourse(courseId);
        if (!course) {
          throw new ServiceError("course_not_found", "课程不存在。");
        }

        const existing = await store.readEvents(courseId);
        if (
          existing.events.some(
            (event) => event.type === "explanation" && event.unitId === unitKind,
          )
        ) {
          throw new ServiceError("explanation_exists", "该单元已有讲解。");
        }

        const stream = await tutorAI.explain(
          {
            technology: course.technology,
            profile: course.profile,
            outline: course.outline,
            unit: unitKind,
          },
          { signal },
        );

        handlers.onStart?.();

        const content = await consumeGeneratedText(
          stream.chunks,
          signal,
          handlers.onDelta,
        );

        const eventResult = explanationEventSchema.safeParse({
          id: newId(),
          at: now().toISOString(),
          unitId: unitKind,
          type: "explanation",
          data: { content },
          meta: stream.meta,
        });
        if (!eventResult.success) {
          throw new ModelError("invalid_response", "模型返回的讲解内容不符合要求。");
        }

        const event = eventResult.data;
        const html = renderMarkdownToSafeHtml(content);
        await store.appendEvent(courseId, event);
        return { event, html };
      } finally {
        lease.release();
      }
    },

    async chat(courseId, input, handlers = {}) {
      const request = chatRequestSchema.parse(input);
      const { signal } = handlers;
      if (signal?.aborted) {
        throw new ModelError("aborted", "模型请求已取消。");
      }

      const lease = generationLock.tryAcquire(courseId);
      if (!lease) {
        throw new ServiceError(
          "generation_in_progress",
          "课程正在生成内容，请稍后再试。",
        );
      }

      try {
        const course = await store.readCourse(courseId);
        if (!course) {
          throw new ServiceError("course_not_found", "课程不存在。");
        }

        // 追问绑定发起时的单元；旧客户端未提供时退回课程当前单元。
        const targetUnit = request.unit ?? course.progress.currentUnitId;
        const existing = await store.readEvents(courseId);

        const explanation = existing.events
          .filter(
            (event): event is LearningEventOfType<"explanation"> =>
              event.type === "explanation" && event.unitId === targetUnit,
          )
          .at(-1);
        if (!explanation) {
          throw new ServiceError(
            "explanation_required",
            "请先生成当前单元的讲解。",
          );
        }

        const history = existing.events
          .filter(
            (event): event is LearningEventOfType<"chat"> =>
              event.type === "chat" && event.unitId === targetUnit,
          )
          .map((event) => ({
            user: event.data.user.content,
            assistant: event.data.assistant.content,
          }));

        const stream = await tutorAI.chat(
          {
            technology: course.technology,
            profile: course.profile,
            outline: course.outline,
            unit: targetUnit,
            explanation: explanation.data.content,
            history,
            question: request.question,
          },
          { signal },
        );

        handlers.onStart?.();

        const content = await consumeGeneratedText(
          stream.chunks,
          signal,
          handlers.onDelta,
        );

        const eventResult = chatEventSchema.safeParse({
          id: newId(),
          at: now().toISOString(),
          unitId: targetUnit,
          type: "chat",
          data: {
            user: { content: request.question },
            assistant: { content },
          },
          meta: stream.meta,
        });
        if (!eventResult.success) {
          throw new ModelError("invalid_response", "模型返回的内容不符合要求。");
        }

        const event = eventResult.data;
        const html = renderMarkdownToSafeHtml(content);
        await store.appendEvent(courseId, event);
        return { event, html };
      } finally {
        lease.release();
      }
    },

    async focusLesson(courseId, input, handlers = {}) {
      const request = focusLessonRequestSchema.parse(input);
      const { signal } = handlers;
      if (signal?.aborted) {
        throw new ModelError("aborted", "模型请求已取消。");
      }

      const course = await store.readCourse(courseId);
      if (!course) {
        throw new ServiceError("course_not_found", "课程不存在。");
      }

      const snapshot = await store.readEvents(courseId);
      const attempt = findAttempt(snapshot.events, request.attemptId);
      if (!attempt) {
        throw new ServiceError(
          "focus_target_not_found",
          "找不到对应的评审反馈或评分标准。",
        );
      }

      const reviewCriterion =
        attempt.data.review.criteria[request.criterionIndex];
      if (!reviewCriterion) {
        throw new ServiceError(
          "focus_target_not_found",
          "找不到对应的评审反馈或评分标准。",
        );
      }
      const learningPlan = reviewCriterion.learningPlan;
      if (learningPlan === undefined) {
        throw new ServiceError(
          "focus_plan_required",
          "这条评审反馈没有学习计划，请重新提交评审后再生成。",
        );
      }

      const existing = findFocusLesson(
        snapshot.events,
        request.attemptId,
        request.criterionIndex,
      );
      if (existing) {
        handlers.onStart?.();
        return {
          event: existing,
          html: renderMarkdownToSafeHtml(existing.data.content),
        };
      }

      const lease = generationLock.tryAcquire(courseId);
      if (!lease) {
        throw new ServiceError(
          "generation_in_progress",
          "课程正在生成内容，请稍后再试。",
        );
      }

      try {
        const refreshed = await store.readEvents(courseId);
        const existingAfterLock = findFocusLesson(
          refreshed.events,
          request.attemptId,
          request.criterionIndex,
        );
        if (existingAfterLock) {
          handlers.onStart?.();
          return {
            event: existingAfterLock,
            html: renderMarkdownToSafeHtml(existingAfterLock.data.content),
          };
        }

        const explanation = latestExplanation(
          refreshed.events,
          attempt.unitId,
        );
        const mode =
          reviewCriterion.result === "met" ? "extend" : "reinforce";
        const stream = await (async () => {
          if (attempt.type === "check.attempt") {
            const definition = findDefinition(
              refreshed.events,
              attempt.data.checkId,
            );
            if (!definition || !explanation) {
              throw new ServiceError(
                "focus_context_missing",
                "这条自检反馈缺少生成微课所需的题目或讲解，请重新生成自检或讲解。",
              );
            }
            return tutorAI.focusLesson(
              {
                technology: course.technology,
                profile: course.profile,
                outline: course.outline,
                unit: attempt.unitId,
                explanation: explanation.data.content,
                question: definition.data.question,
                submission: attempt.data.submission.content,
                criterion: reviewCriterion.criterion,
                result: reviewCriterion.result,
                evidence: reviewCriterion.evidence,
                comment: reviewCriterion.comment,
                learningPlan,
                mode,
              },
              { signal },
            );
          }

          const definition = findTaskDefinition(
            refreshed.events,
            attempt.data.taskId,
          );
          if (!definition || !explanation) {
            throw new ServiceError(
              "focus_context_missing",
              "这条任务评审缺少生成微课所需的任务定义或讲解，请先生成任务和讲解。",
            );
          }
          return tutorAI.taskFocusLesson(
            {
              technology: course.technology,
              profile: course.profile,
              outline: course.outline,
              unit: attempt.unitId,
              explanation: explanation.data.content,
              task: {
                title: definition.data.title,
                goal: definition.data.goal,
                deliverable: definition.data.deliverable,
                constraints: definition.data.constraints,
                hints: definition.data.hints,
                criteria: definition.data.criteria,
              },
              submission: attempt.data.submission.content,
              criterion: reviewCriterion.criterion,
              result: reviewCriterion.result,
              evidence: reviewCriterion.evidence,
              comment: reviewCriterion.comment,
              learningPlan,
              mode,
            },
            { signal },
          );
        })();

        handlers.onStart?.();

        const content = await consumeGeneratedText(
          stream.chunks,
          signal,
          handlers.onDelta,
        );

        const eventResult = focusLessonEventSchema.safeParse({
          id: newId(),
          at: now().toISOString(),
          unitId: attempt.unitId,
          type: "focus.lesson",
          data: {
            attemptId: attempt.id,
            criterionIndex: request.criterionIndex,
            mode,
            criterion: reviewCriterion.criterion,
            learningPlan,
            content,
          },
          meta: stream.meta,
        });
        if (!eventResult.success) {
          throw new ModelError("invalid_response", "模型返回的微课内容不符合要求。");
        }

        const event = eventResult.data;
        const html = renderMarkdownToSafeHtml(content);
        await store.appendEvent(courseId, event);
        return { event, html };
      } finally {
        lease.release();
      }
    },

    async glossary(courseId, options = {}) {
      const { signal, regenerate = false } = options;
      if (signal?.aborted) {
        throw new ModelError("aborted", "模型请求已取消。");
      }

      const course = await store.readCourse(courseId);
      if (!course) {
        throw new ServiceError("course_not_found", "课程不存在。");
      }

      const snapshot = await store.readEvents(courseId);
      const existing = latestGlossary(snapshot.events);
      const sourceBeforeLock = buildGlossarySource(course, snapshot.events);
      if (
        existing &&
        !regenerate &&
        existing.data.sourceFingerprint ===
          glossarySourceFingerprint(sourceBeforeLock)
      ) {
        return { event: existing, created: false };
      }

      const lease = generationLock.tryAcquire(courseId);
      if (!lease) {
        throw new ServiceError(
          "generation_in_progress",
          "课程正在生成内容，请稍后再试。",
        );
      }

      try {
        const refreshedCourse = await store.readCourse(courseId);
        if (!refreshedCourse) {
          throw new ServiceError("course_not_found", "课程不存在。");
        }

        const refreshed = await store.readEvents(courseId);
        const existingAfterLock = latestGlossary(refreshed.events);
        const source = buildGlossarySource(refreshedCourse, refreshed.events);
        const sourceFingerprint = glossarySourceFingerprint(source);
        if (
          existingAfterLock &&
          !regenerate &&
          existingAfterLock.data.sourceFingerprint === sourceFingerprint
        ) {
          return { event: existingAfterLock, created: false };
        }

        const generated = await tutorAI.glossary(source, { signal });
        if (signal?.aborted) {
          throw new ModelError("aborted", "模型请求已取消。");
        }

        const eventResult = glossaryEventSchema.safeParse({
          id: newId(),
          at: now().toISOString(),
          type: "glossary",
          data: {
            ...generated.glossary,
            sourceFingerprint,
          },
          meta: generated.meta,
        });
        if (!eventResult.success) {
          throw new ModelError(
            "invalid_response",
            "模型返回的关键词表不符合要求。",
          );
        }

        await store.appendEvent(courseId, eventResult.data);
        return { event: eventResult.data, created: true };
      } finally {
        lease.release();
      }
    },
  };
}
