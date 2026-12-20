import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ModelSettingsUpdate,
  ModelSettingsView,
} from "../../../shared/index.js";
import {
  fetchModelSettings,
  removeSavedModelSettings,
  testModelConnection,
  updateModelSettings,
} from "../../api/client.js";
import { healthQueryKey } from "../health.js";

export const modelSettingsQueryKey = ["model-settings"] as const;

export function useModelSettings() {
  return useQuery({
    queryKey: modelSettingsQueryKey,
    queryFn: () => fetchModelSettings(),
  });
}

function useModelSettingsResult() {
  const queryClient = useQueryClient();
  return (settings: ModelSettingsView) => {
    queryClient.setQueryData<ModelSettingsView>(
      modelSettingsQueryKey,
      settings,
    );
    void queryClient.invalidateQueries({ queryKey: healthQueryKey });
  };
}

export function useUpdateModelSettings() {
  const applyResult = useModelSettingsResult();
  return useMutation({
    mutationFn: (input: ModelSettingsUpdate) => updateModelSettings(input),
    onSuccess: applyResult,
  });
}

export function useRemoveSavedModelSettings() {
  const applyResult = useModelSettingsResult();
  return useMutation({
    mutationFn: () => removeSavedModelSettings(),
    onSuccess: applyResult,
  });
}

export function useTestModelConnection() {
  return useMutation({
    mutationFn: () => testModelConnection(),
  });
}
