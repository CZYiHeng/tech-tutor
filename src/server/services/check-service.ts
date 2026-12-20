import { randomUUID } from "node:crypto";
import {
  checkAttemptEventSchema,
  checkDefinitionEventSchema,
  checkQuestionSchema,
  checkSkipEventSchema,
  textSubmissionSchema,
  type CheckDefinition,
  type CheckQuestion,
  type LearningEvent,
  type LearningEventOfType,
  type ReviewRequest,
  type RubricReviewer,
  type TextSubmission,
  type UnitKind,
} from "../../shared/index.js";
import { ModelError } from "../ai/model-runner.js";
import type { TutorAI } from "../ai/tutor-ai.js";
import { reviewCriteriaMatch } from "../review-rules.js";
import type { CourseStore } from "../store/contracts.js";
import { ServiceError } from "./errors.js";
import type { GenerationLock } from "./generation-lock.js";

export interface CheckDefinitionResult {
  readonly check: CheckQuestion;
  readonly created: boolean;
}

export interface CheckAttemptResult {
  readonly event: LearningEventOfType<"check.attempt">;
  readonly assessment: "feedback";
}

export interface CheckService {
  define(
    courseId: string,
    unitKind: UnitKind,
    options?: { readonly signal?: AbortSignal },
  ): Promise<CheckDefinitionResult>;
  attempt(
    courseId: string,
    checkId: string,
    submission: TextSubmission,
    options?: { readonly signal?: AbortSignal },
  ): Promise<CheckAttemptResult>;
  skip(
    courseId: string,
    unitKind: UnitKind,
  ): Promise<LearningEventOfType<"check.skip">>;
}

export interface CheckServiceOptions {
  readonly store: CourseStore;
  readonly tutorAI: TutorAI;
  readonly reviewer: RubricReviewer;
  readonly generationLock: GenerationLock;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

function latestDefinition(
  events: readonly LearningEvent[],
  unitKind: UnitKind,
): LearningEventOfType<"check.definition"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"check.definition"> =>
        event.type === "check.definition" && event.unitId === unitKind,
    )
    .at(-1);
}

function latestExplanation(
  events: readonly LearningEvent[],
  unitKind: UnitKind,
): LearningEventOfType<"explanation"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"explanation"> =>
        event.type === "explanation" && event.unitId === unitKind,
    )
    .at(-1);
}

function definitionByCheckId(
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

function toCheckQuestion(definition: CheckDefinition): CheckQuestion {
  return checkQuestionSchema.parse({
    checkId: definition.checkId,
    question: definition.question,
    criteria: definition.criteria,
  });
}

export function createCheckService({
  store,
  tutorAI,
  reviewer,
  generationLock,
  now = () => new Date(),
  newId = () => randomUUID(),
}: CheckServiceOptions): CheckService {
  return {
    async define(courseId, unitKind, options = {}) {
      const { signal } = options;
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

        const existingEvents = await store.readEvents(courseId);
        const existing = latestDefinition(existingEvents.events, unitKind);
        if (existing) {
          return {
            check: toCheckQuestion(existing.data),
            created: false,
          };
        }

        const explanation = latestExplanation(existingEvents.events, unitKind);
        if (!explanation) {
          throw new ServiceError(
            "explanation_required",
            "请先生成当前单元的讲解。",
          );
        }

        const draftResult = await tutorAI.defineCheck(
          {
            technology: course.technology,
            profile: course.profile,
            outline: course.outline,
            unit: unitKind,
            explanation: explanation.data.content,
          },
          { signal },
        );

        if (signal?.aborted) {
          throw new ModelError("aborted", "模型请求已取消。");
        }

        const checkId = newId();
        const event = checkDefinitionEventSchema.parse({
          id: newId(),
          at: now().toISOString(),
          unitId: unitKind,
          type: "check.definition",
          data: {
            checkId,
            ...draftResult.draft,
          },
          meta: draftResult.meta,
        });
        await store.appendEvent(courseId, event);
        return {
          check: toCheckQuestion(event.data),
          created: true,
        };
      } finally {
        lease.release();
      }
    },

    async attempt(courseId, checkId, submission, options = {}) {
      const validatedSubmission = textSubmissionSchema.parse(submission);
      const { signal } = options;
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

        const existingEvents = await store.readEvents(courseId);
        const definition = definitionByCheckId(existingEvents.events, checkId);
        if (!definition) {
          throw new ServiceError("check_not_found", "自检不存在。");
        }

        const request: ReviewRequest = {
          criteria: definition.data.criteria,
          referencePoints: definition.data.referencePoints,
          submission: validatedSubmission,
          context: definition.data.question,
        };
        const outcome = await reviewer.review(request, { signal });

        if (!reviewCriteriaMatch(outcome.review, definition.data.criteria)) {
          throw new ModelError("invalid_response", "模型返回的评审结果不符合要求。");
        }
        if (signal?.aborted) {
          throw new ModelError("aborted", "模型请求已取消。");
        }

        const event = checkAttemptEventSchema.parse({
          id: newId(),
          at: now().toISOString(),
          unitId: definition.unitId,
          type: "check.attempt",
          data: {
            checkId,
            submission: validatedSubmission,
            review: outcome.review,
          },
          meta: outcome.meta,
        });
        await store.appendEvent(courseId, event);
        return { event, assessment: "feedback" };
      } finally {
        lease.release();
      }
    },

    async skip(courseId, unitKind) {
      const course = await store.readCourse(courseId);
      if (!course) {
        throw new ServiceError("course_not_found", "课程不存在。");
      }

      const existingEvents = await store.readEvents(courseId);
      const definition = latestDefinition(existingEvents.events, unitKind);
      const event = checkSkipEventSchema.parse({
        id: newId(),
        at: now().toISOString(),
        unitId: unitKind,
        type: "check.skip",
        data: {
          checkId: definition?.data.checkId ?? null,
        },
      });

      await store.appendEvent(courseId, event);
      return event;
    },
  };
}
