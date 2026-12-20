import {
  clientLearningEventSchema,
  type ClientLearningEvent,
  type LearningEvent,
} from "../shared/index.js";

/**
 * 把服务端完整事件投影为客户端事件。
 * 自检定义必须去掉 referencePoints，其他事件也必须先通过客户端契约校验。
 */
export function toClientLearningEvent(event: LearningEvent): ClientLearningEvent {
  if (event.type === "check.definition") {
    return clientLearningEventSchema.parse({
      id: event.id,
      at: event.at,
      unitId: event.unitId,
      type: event.type,
      data: {
        checkId: event.data.checkId,
        question: event.data.question,
        criteria: event.data.criteria,
      },
      meta: event.meta,
    });
  }
  if (event.type === "task.definition") {
    return clientLearningEventSchema.parse({
      id: event.id,
      at: event.at,
      unitId: event.unitId,
      type: event.type,
      data: {
        taskId: event.data.taskId,
        title: event.data.title,
        goal: event.data.goal,
        deliverable: event.data.deliverable,
        constraints: event.data.constraints,
        hints: event.data.hints,
        criteria: event.data.criteria,
      },
      meta: event.meta,
    });
  }
  return clientLearningEventSchema.parse(event);
}

export function toClientLearningEvents(
  events: readonly LearningEvent[],
): ClientLearningEvent[];
export function toClientLearningEvents<TEvent, TClientEvent>(
  events: readonly TEvent[],
  project: (event: TEvent) => TClientEvent,
): TClientEvent[];
export function toClientLearningEvents<TEvent, TClientEvent>(
  events: readonly TEvent[],
  project?: (event: TEvent) => TClientEvent,
): ClientLearningEvent[] | TClientEvent[] {
  if (project) return events.map(project);
  return (events as readonly LearningEvent[]).map(toClientLearningEvent);
}
