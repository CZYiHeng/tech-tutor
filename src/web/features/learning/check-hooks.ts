import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  CheckAttemptInput,
  CheckAttemptResponse,
  CheckSkipResponse,
  CourseDetailResponse,
  UnitKind,
  UnitProgressView,
} from "../../../shared/index.js";
import {
  generateCheck,
  skipCheck,
  submitCheckAttempt,
} from "../../api/client.js";
import { courseKeys } from "../courses/hooks.js";

type CheckEvent = CheckAttemptResponse["event"] | CheckSkipResponse["event"];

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
  checkId: string,
): CourseDetailResponse {
  return updateUnitProgress(detail, unitKind, (unit) => ({
    ...unit,
    checkStatus: unit.attemptCount > 0 ? "attempted" : "defined",
    latestCheckId: checkId,
  }));
}

function appendCheckEvent(
  detail: CourseDetailResponse,
  event: CheckEvent,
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
        if (event.type === "check.attempt") {
          return {
            ...unit,
            checkStatus: "attempted",
            attemptCount: unit.attemptCount + 1,
            latestCheckId: event.data.checkId,
          };
        }
        return {
          ...unit,
          checkStatus: unit.attemptCount > 0 ? "attempted" : "skipped",
          latestCheckId: event.data.checkId ?? unit.latestCheckId,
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

export function useGenerateCheck(courseId: string, unitKind: UnitKind) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => generateCheck(courseId, unitKind),
    onSuccess: (check) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(courseId),
        (current) =>
          current ? applyDefinition(current, unitKind, check.checkId) : current,
      );
      invalidateDetail(queryClient, courseId);
    },
  });
}

export function useSubmitCheckAttempt(courseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: {
      checkId: string;
      input: CheckAttemptInput;
    }) =>
      submitCheckAttempt(courseId, variables.checkId, variables.input),
    onSuccess: (response) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(courseId),
        (current) =>
          current ? appendCheckEvent(current, response.event) : current,
      );
      invalidateDetail(queryClient, courseId);
    },
  });
}

export function useSkipCheck(courseId: string, unitKind: UnitKind) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => skipCheck(courseId, unitKind),
    onSuccess: (response) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(courseId),
        (current) =>
          current ? appendCheckEvent(current, response.event) : current,
      );
      invalidateDetail(queryClient, courseId);
    },
  });
}
