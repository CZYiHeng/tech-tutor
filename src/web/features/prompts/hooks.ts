import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  PromptRollbackInput,
  PromptSettingResponse,
  PromptSettingsListResponse,
  PromptSettingUpdate,
} from "../../../shared/index.js";
import {
  fetchPromptDetail,
  fetchPromptSettings,
  resetPromptSetting,
  rollbackPromptSetting,
  updatePromptSetting,
} from "../../api/client.js";

export const promptSettingsQueryKey = ["prompt-settings"] as const;

export function promptDetailQueryKey(id: string, version: string) {
  return ["prompt-settings", id, version] as const;
}

export function usePromptSettings() {
  return useQuery({
    queryKey: promptSettingsQueryKey,
    queryFn: () => fetchPromptSettings(),
  });
}

export function usePromptDetail(id: string, version: string) {
  return useQuery({
    queryKey: promptDetailQueryKey(id, version),
    queryFn: () => fetchPromptDetail(id, version),
    enabled: id.length > 0 && version.length > 0,
  });
}

function usePromptResult(id: string, version: string) {
  const queryClient = useQueryClient();
  return (result: PromptSettingResponse) => {
    queryClient.setQueryData<PromptSettingResponse>(
      promptDetailQueryKey(id, version),
      result,
    );
    void queryClient.invalidateQueries({
      queryKey: promptSettingsQueryKey,
      exact: true,
    });
  };
}

export function useUpdatePromptSetting(id: string, version: string) {
  const applyResult = usePromptResult(id, version);
  return useMutation({
    mutationFn: (input: PromptSettingUpdate) =>
      updatePromptSetting(id, version, input),
    onSuccess: applyResult,
  });
}

export function useResetPromptSetting(id: string, version: string) {
  const applyResult = usePromptResult(id, version);
  return useMutation({
    mutationFn: () => resetPromptSetting(id, version),
    onSuccess: applyResult,
  });
}

export function useRollbackPromptSetting(id: string, version: string) {
  const applyResult = usePromptResult(id, version);
  return useMutation({
    mutationFn: (input: PromptRollbackInput) =>
      rollbackPromptSetting(id, version, input),
    onSuccess: applyResult,
  });
}
