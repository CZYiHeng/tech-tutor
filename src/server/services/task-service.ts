import { randomUUID } from "node:crypto";
import {
  documentSubmissionSchema,
  taskAttemptEventSchema,
  taskDefinitionEventSchema,
  taskSkipEventSchema,
  taskSpecSchema,
  type Course,
  type DocumentSubmission,
  type LearningEvent,
  type LearningEventOfType,
  type ReviewRequest,
  type RubricReviewer,
  type TaskDefinition,
  type TaskSpec,
  type UnitKind,
} from "../../shared/index.js";
import { ModelError } from "../ai/model-runner.js";
import type { TutorAI } from "../ai/tutor-ai.js";
import { reviewCriteriaMatch } from "../review-rules.js";
import type { CourseStore } from "../store/contracts.js";
import { ServiceError } from "./errors.js";
import type { GenerationLock } from "./generation-lock.js";

export interface TaskDefinitionResult {
  readonly task: TaskSpec;
  readonly created: boolean;
}

export interface TaskAttemptResult {
  readonly event: LearningEventOfType<"task.attempt">;
  readonly assessment: "feedback";
}

export interface TaskService {
  define(
    courseId: string,
    unitKind: UnitKind,
    options?: { readonly signal?: AbortSignal },
  ): Promise<TaskDefinitionResult>;
  attempt(
    courseId: string,
    taskId: string,
    submission: DocumentSubmission,
    options?: { readonly signal?: AbortSignal },
  ): Promise<TaskAttemptResult>;
  skip(
    courseId: string,
    unitKind: UnitKind,
  ): Promise<LearningEventOfType<"task.skip">>;
}

export interface TaskServiceOptions {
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
): LearningEventOfType<"task.definition"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"task.definition"> =>
        event.type === "task.definition" && event.unitId === unitKind,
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

function definitionByTaskId(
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

function toTaskSpec(definition: TaskDefinition): TaskSpec {
  return taskSpecSchema.parse({
    taskId: definition.taskId,
    title: definition.title,
    goal: definition.goal,
    deliverable: definition.deliverable,
    constraints: definition.constraints,
    hints: definition.hints,
    criteria: definition.criteria,
  });
}

function buildTaskContext(
  course: Course,
  unitKind: UnitKind,
  definition: TaskDefinition,
): string {
  const unit = course.outline.sections.find(
    (section) => section.kind === unitKind,
  );
  if (!unit) {
    throw new ModelError("invalid_request", "课程大纲缺少当前单元。");
  }

  return JSON.stringify(
    {
      technology: course.technology,
      unit: {
        kind: unit.kind,
        title: unit.title,
        focus: unit.focus,
      },
      task: {
        title: definition.title,
        goal: definition.goal,
        deliverable: definition.deliverable,
        constraints: definition.constraints,
        hints: definition.hints,
      },
    },
    null,
    2,
  );
}

export function createTaskService({
  store,
  tutorAI,
  reviewer,
  generationLock,
  now = () => new Date(),
  newId = () => randomUUID(),
}: TaskServiceOptions): TaskService {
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
            task: toTaskSpec(existing.data),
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

        const draftResult = await tutorAI.defineTask(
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

        const taskId = newId();
        const event = taskDefinitionEventSchema.parse({
          id: newId(),
          at: now().toISOString(),
          unitId: unitKind,
          type: "task.definition",
          data: {
            taskId,
            ...draftResult.draft,
          },
          meta: draftResult.meta,
        });
        await store.appendEvent(courseId, event);
        return { task: toTaskSpec(event.data), created: true };
      } finally {
        lease.release();
      }
    },

    async attempt(courseId, taskId, submission, options = {}) {
      const validatedSubmission = documentSubmissionSchema.parse(submission);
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
        const definition = definitionByTaskId(existingEvents.events, taskId);
        if (!definition) {
          throw new ServiceError("task_not_found", "设计文档任务不存在。");
        }

        const request: ReviewRequest = {
          criteria: definition.data.criteria,
          referencePoints: definition.data.referencePoints,
          submission: validatedSubmission,
          context: buildTaskContext(course, definition.unitId, definition.data),
        };
        const outcome = await reviewer.review(request, { signal });

        if (!reviewCriteriaMatch(outcome.review, definition.data.criteria)) {
          throw new ModelError(
            "invalid_response",
            "模型返回的任务评审结果不符合要求。",
          );
        }
        if (signal?.aborted) {
          throw new ModelError("aborted", "模型请求已取消。");
        }

        const event = taskAttemptEventSchema.parse({
          id: newId(),
          at: now().toISOString(),
          unitId: definition.unitId,
          type: "task.attempt",
          data: {
            taskId: definition.data.taskId,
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
      const event = taskSkipEventSchema.parse({
        id: newId(),
        at: now().toISOString(),
        unitId: unitKind,
        type: "task.skip",
        data: {
          taskId: definition?.data.taskId ?? null,
        },
      });

      await store.appendEvent(courseId, event);
      return event;
    },
  };
}
