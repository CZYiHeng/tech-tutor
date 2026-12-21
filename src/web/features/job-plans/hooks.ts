import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createJobPlan,
  createJobProblemCourse,
  deleteJobPlan,
  fetchJobPlan,
  fetchJobPlans,
} from "../../api/client.js";
import type {
  CreateJobPlanInput,
  JobPlanListResponse,
  JobPlan,
} from "../../../shared/index.js";
import { courseKeys } from "../courses/hooks.js";

export const jobPlanKeys = {
  all: ["job-plans"] as const,
  detail: (id: string) => ["job-plans", id] as const,
};

export function useJobPlans() {
  return useQuery({
    queryKey: jobPlanKeys.all,
    queryFn: () => fetchJobPlans(),
  });
}

export function useJobPlan(id: string) {
  return useQuery({
    queryKey: jobPlanKeys.detail(id),
    queryFn: () => fetchJobPlan(id),
    enabled: id.length > 0,
  });
}

export function useCreateJobPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateJobPlanInput) => createJobPlan(input),
    onSuccess: (plan) => {
      queryClient.setQueryData<JobPlan>(jobPlanKeys.detail(plan.id), plan);
      void queryClient.invalidateQueries({
        queryKey: jobPlanKeys.all,
        exact: true,
      });
    },
  });
}

export function useDeleteJobPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteJobPlan(id),
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: jobPlanKeys.detail(id) });
      queryClient.setQueryData<JobPlanListResponse>(
        jobPlanKeys.all,
        (current) =>
          current
            ? {
                ...current,
                plans: current.plans.filter((plan) => plan.id !== id),
              }
            : current,
      );
      void queryClient.invalidateQueries({ queryKey: jobPlanKeys.all });
    },
  });
}

export function useCreateProblemCourse(planId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (problemId: string) =>
      createJobProblemCourse(planId, problemId),
    onSuccess: (result) => {
      queryClient.setQueryData<JobPlan>(
        jobPlanKeys.detail(planId),
        (current) => (current ? result.plan : current),
      );
      void queryClient.invalidateQueries({ queryKey: courseKeys.all });
      void queryClient.invalidateQueries({
        queryKey: jobPlanKeys.all,
        exact: true,
      });
    },
  });
}
