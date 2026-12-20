import {
  UNIT_KINDS,
  type CheckStatus,
  type Course,
  type CourseProgressView,
  type LearningEvent,
  type TaskStatus,
  type UnitKind,
} from "../../shared/index.js";

interface UnitAccumulator {
  explanationAvailable: boolean;
  lastDefinitionIndex: number | null;
  lastSkipIndex: number | null;
  attemptCount: number;
  latestCheckId: string | null;
  lastTaskDefinitionIndex: number | null;
  lastTaskSkipIndex: number | null;
  taskAttemptCount: number;
  latestTaskId: string | null;
}

/**
 * 从课程进度和按时间顺序读取的事件推导单元状态。该函数不读写文件。
 * 跳过之后又重新生成自检的，以后发生的事件为准；有尝试记录时状态为 attempted。
 */
export function deriveCourseProgress(
  course: Pick<Course, "progress">,
  events: readonly LearningEvent[],
): CourseProgressView {
  const accumulators = new Map<UnitKind, UnitAccumulator>(
    UNIT_KINDS.map((kind) => [
      kind,
      {
        explanationAvailable: false,
        lastDefinitionIndex: null,
        lastSkipIndex: null,
        attemptCount: 0,
        latestCheckId: null,
        lastTaskDefinitionIndex: null,
        lastTaskSkipIndex: null,
        taskAttemptCount: 0,
        latestTaskId: null,
      },
    ]),
  );

  events.forEach((event, index) => {
    if (!("unitId" in event)) return;
    const current = accumulators.get(event.unitId);
    if (!current) return;

    if (event.type === "explanation") {
      current.explanationAvailable = true;
    } else if (event.type === "check.definition") {
      current.lastDefinitionIndex = index;
      current.latestCheckId = event.data.checkId;
    } else if (event.type === "check.attempt") {
      current.attemptCount += 1;
    } else if (event.type === "check.skip") {
      current.lastSkipIndex = index;
      if (current.latestCheckId === null && event.data.checkId !== null) {
        current.latestCheckId = event.data.checkId;
      }
    } else if (event.type === "task.definition") {
      current.lastTaskDefinitionIndex = index;
      current.latestTaskId = event.data.taskId;
    } else if (event.type === "task.attempt") {
      current.taskAttemptCount += 1;
    } else if (event.type === "task.skip") {
      current.lastTaskSkipIndex = index;
      if (current.latestTaskId === null && event.data.taskId !== null) {
        current.latestTaskId = event.data.taskId;
      }
    }
  });

  const completedUnits = new Set(course.progress.completedUnits);
  const units = UNIT_KINDS.map((unitId) => {
    const current = accumulators.get(unitId);
    if (!current) {
      throw new Error("Unreachable: unit accumulator missing");
    }

    let checkStatus: CheckStatus;
    if (current.attemptCount > 0) {
      checkStatus = "attempted";
    } else if (
      current.lastDefinitionIndex !== null &&
      (current.lastSkipIndex === null || current.lastDefinitionIndex > current.lastSkipIndex)
    ) {
      checkStatus = "defined";
    } else if (current.lastSkipIndex !== null) {
      checkStatus = "skipped";
    } else {
      checkStatus = "not_started";
    }

    let taskStatus: TaskStatus;
    if (current.taskAttemptCount > 0) {
      taskStatus = "attempted";
    } else if (
      current.lastTaskDefinitionIndex !== null &&
      (current.lastTaskSkipIndex === null ||
        current.lastTaskDefinitionIndex > current.lastTaskSkipIndex)
    ) {
      taskStatus = "defined";
    } else if (current.lastTaskSkipIndex !== null) {
      taskStatus = "skipped";
    } else {
      taskStatus = "not_started";
    }

    return {
      unitId,
      completed: completedUnits.has(unitId),
      explanationAvailable: current.explanationAvailable,
      checkStatus,
      attemptCount: current.attemptCount,
      latestCheckId: current.latestCheckId,
      taskStatus,
      taskAttemptCount: current.taskAttemptCount,
      latestTaskId: current.latestTaskId,
    };
  });

  return {
    currentUnitId: course.progress.currentUnitId,
    completedUnits: [...course.progress.completedUnits],
    units,
  };
}
