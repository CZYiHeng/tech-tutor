import { randomUUID } from "node:crypto";
import {
  exampleEventSchema,
  type LearningEvent,
  type LearningEventOfType,
  type TaskDefinition,
  type UnitKind,
} from "../../shared/index.js";
import { ModelError } from "../ai/model-runner.js";
import type { TutorAI } from "../ai/tutor-ai.js";
import { latestExplanation } from "../glossary-source.js";
import { renderMarkdownToSafeHtml } from "../markdown.js";
import type { CourseStore } from "../store/contracts.js";
import { ServiceError } from "./errors.js";
import { consumeGeneratedText } from "./generated-text.js";
import type { GenerationLock } from "./generation-lock.js";
import type { StreamingHandlers } from "./learning-service.js";

export interface ExampleResult {
  readonly event: LearningEventOfType<"example">;
  readonly html: string;
  readonly created: boolean;
}

export interface ExampleService {
  generate(
    courseId: string,
    unitKind: UnitKind,
    handlers?: StreamingHandlers,
  ): Promise<ExampleResult>;
}

export interface ExampleServiceOptions {
  readonly store: CourseStore;
  readonly tutorAI: TutorAI;
  readonly generationLock: GenerationLock;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

function latestTaskDefinition(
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

function hasTaskAttempt(
  events: readonly LearningEvent[],
  unitKind: UnitKind,
  taskId: string,
): boolean {
  return events.some(
    (event) =>
      event.type === "task.attempt" &&
      event.unitId === unitKind &&
      event.data.taskId === taskId,
  );
}

function findExample(
  events: readonly LearningEvent[],
  unitKind: UnitKind,
  taskId: string,
): LearningEventOfType<"example"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"example"> =>
        event.type === "example" &&
        event.unitId === unitKind &&
        event.data.taskId === taskId,
    )
    .at(-1);
}

function requireExampleContext(
  events: readonly LearningEvent[],
  unitKind: UnitKind,
): {
  readonly task: LearningEventOfType<"task.definition">;
  readonly explanation: LearningEventOfType<"explanation">;
} {
  const task = latestTaskDefinition(events, unitKind);
  if (!task) {
    throw new ServiceError(
      "example_task_required",
      "请先生成当前单元的设计文档任务。",
    );
  }
  if (!hasTaskAttempt(events, unitKind, task.data.taskId)) {
    throw new ServiceError(
      "example_attempt_required",
      "请先提交一次设计文档并查看评审，再查看示例。",
    );
  }
  const explanation = latestExplanation(events, unitKind);
  if (!explanation) {
    throw new ServiceError(
      "explanation_required",
      "请先生成当前单元的讲解。",
    );
  }
  return { task, explanation };
}

/**
 * 示例只读取任务的公开字段和当前单元讲解；隐藏参考要点不进入模型输入，
 * 也不会被写入示例事件。
 */
function toExampleTask(task: TaskDefinition) {
  return {
    title: task.title,
    goal: task.goal,
    deliverable: task.deliverable,
    constraints: task.constraints,
    hints: task.hints,
    criteria: task.criteria,
  };
}

function existingResult(
  event: LearningEventOfType<"example">,
  handlers: StreamingHandlers,
): ExampleResult {
  handlers.onStart?.();
  return {
    event,
    html: renderMarkdownToSafeHtml(event.data.content),
    created: false,
  };
}

export function createExampleService({
  store,
  tutorAI,
  generationLock,
  now = () => new Date(),
  newId = () => randomUUID(),
}: ExampleServiceOptions): ExampleService {
  return {
    async generate(courseId, unitKind, handlers = {}) {
      const { signal } = handlers;
      if (signal?.aborted) {
        throw new ModelError("aborted", "模型请求已取消。");
      }

      const course = await store.readCourse(courseId);
      if (!course) {
        throw new ServiceError("course_not_found", "课程不存在。");
      }

      const snapshot = await store.readEvents(courseId);
      const latestTask = latestTaskDefinition(snapshot.events, unitKind);
      if (!latestTask) {
        throw new ServiceError(
          "example_task_required",
          "请先生成当前单元的设计文档任务。",
        );
      }
      const existing = findExample(
        snapshot.events,
        unitKind,
        latestTask.data.taskId,
      );
      if (existing) {
        return existingResult(existing, handlers);
      }
      requireExampleContext(snapshot.events, unitKind);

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
        const latestTaskAfterLock = latestTaskDefinition(
          refreshed.events,
          unitKind,
        );
        if (!latestTaskAfterLock) {
          throw new ServiceError(
            "example_task_required",
            "请先生成当前单元的设计文档任务。",
          );
        }
        const existingAfterLock = findExample(
          refreshed.events,
          unitKind,
          latestTaskAfterLock.data.taskId,
        );
        if (existingAfterLock) {
          return existingResult(existingAfterLock, handlers);
        }

        const { task, explanation } = requireExampleContext(
          refreshed.events,
          unitKind,
        );
        const stream = await tutorAI.example(
          {
            technology: refreshedCourse.technology,
            profile: refreshedCourse.profile,
            outline: refreshedCourse.outline,
            unit: unitKind,
            explanation: explanation.data.content,
            task: toExampleTask(task.data),
          },
          { signal },
        );

        handlers.onStart?.();

        const content = await consumeGeneratedText(
          stream.chunks,
          signal,
          handlers.onDelta,
        );

        const eventResult = exampleEventSchema.safeParse({
          id: newId(),
          at: now().toISOString(),
          unitId: unitKind,
          type: "example",
          data: {
            taskId: task.data.taskId,
            content,
          },
          meta: stream.meta,
        });
        if (!eventResult.success) {
          throw new ModelError("invalid_response", "模型返回的示例内容不符合要求。");
        }

        const event = eventResult.data;
        const html = renderMarkdownToSafeHtml(content);
        await store.appendEvent(courseId, event);
        return { event, html, created: true };
      } finally {
        lease.release();
      }
    },
  };
}
