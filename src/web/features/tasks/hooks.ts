import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  CourseDetailResponse,
  TaskAttemptInput,
  TaskAttemptResponse,
  TaskSkipResponse,
  TaskSpec,
  UnitKind,
  UnitProgressView,
} from "../../../shared/index.js";
import {
  generateTask,
  skipTask,
  submitTaskAttempt,
} from "../../api/client.js";
import { courseKeys } from "../courses/hooks.js";

type TaskEvent = TaskAttemptResponse["event"] | TaskSkipResponse["event"];

function updateUnitProgress(
  detail: CourseDetailResponse,
  unitKind: UnitKind,
  update: (unit: UnitProgressView) => UnitProgressView,
): CourseDetailResponse {
  return {
    ...detail,
    progress: {
      ...detail.progress,
      units: detail.progress.units.map((unit) =>
        unit.unitId === unitKind ? update(unit) : unit,
      ),
    },
  };
}

function applyDefinition(
  detail: CourseDetailResponse,
  unitKind: UnitKind,
  task: TaskSpec,
): CourseDetailResponse {
  return updateUnitProgress(detail, unitKind, (unit) => ({
    ...unit,
    taskStatus: unit.taskAttemptCount > 0 ? "attempted" : "defined",
    latestTaskId: task.taskId,
  }));
}

function appendTaskEvent(
  detail: CourseDetailResponse,
  event: TaskEvent,
): CourseDetailResponse {
  if (detail.activities.some((activity) => activity.id === event.id)) {
    return detail;
  }

  return {
    ...detail,
    activities: [...detail.activities, event],
    progress: {
      ...detail.progress,
      units: detail.progress.units.map((unit) => {
        if (unit.unitId !== event.unitId) return unit;
        if (event.type === "task.attempt") {
          return {
            ...unit,
            taskStatus: "attempted",
            taskAttemptCount: unit.taskAttemptCount + 1,
            latestTaskId: event.data.taskId,
          };
        }
        return {
          ...unit,
          taskStatus: unit.taskAttemptCount > 0 ? "attempted" : "skipped",
          latestTaskId: event.data.taskId ?? unit.latestTaskId,
        };
      }),
    },
  };
}

function invalidateDetail(
  queryClient: ReturnType<typeof useQueryClient>,
  courseId: string,
) {
  void queryClient.invalidateQueries({
    queryKey: courseKeys.detail(courseId),
  });
}

export function useGenerateTask(courseId: string, unitKind: UnitKind) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => generateTask(courseId, unitKind),
    onSuccess: (task) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(courseId),
        (current) => (current ? applyDefinition(current, unitKind, task) : current),
      );
      invalidateDetail(queryClient, courseId);
    },
  });
}

export function useSubmitTaskAttempt(courseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { taskId: string; input: TaskAttemptInput }) =>
      submitTaskAttempt(courseId, variables.taskId, variables.input),
    onSuccess: (response) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(courseId),
        (current) =>
          current ? appendTaskEvent(current, response.event) : current,
      );
      invalidateDetail(queryClient, courseId);
    },
  });
}

export function useSkipTask(courseId: string, unitKind: UnitKind) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => skipTask(courseId, unitKind),
    onSuccess: (response) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(courseId),
        (current) =>
          current ? appendTaskEvent(current, response.event) : current,
      );
      invalidateDetail(queryClient, courseId);
    },
  });
}
