import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createCourse,
  deleteCourse,
  fetchCourseDetail,
  fetchCourses,
  generateGlossary,
  updateOutline,
  updateState,
} from "../../api/client.js";
import type {
  CourseDetailResponse,
  CourseListResponse,
  CourseStateUpdateInput,
  CreateCourseInput,
  OutlineEditInput,
} from "../../../shared/index.js";

export const courseKeys = {
  all: ["courses"] as const,
  detail: (id: string) => ["courses", id] as const,
};

export function useCourses() {
  return useQuery({
    queryKey: courseKeys.all,
    queryFn: () => fetchCourses(),
  });
}

export function useCourseDetail(id: string) {
  return useQuery({
    queryKey: courseKeys.detail(id),
    queryFn: () => fetchCourseDetail(id),
    enabled: id.length > 0,
  });
}

export function useCreateCourse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCourseInput) => createCourse(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: courseKeys.all });
    },
  });
}

export function useDeleteCourse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteCourse(id),
    onSuccess: (_result, id) => {
      queryClient.setQueryData<CourseListResponse>(
        courseKeys.all,
        (current) =>
          current
            ? {
                ...current,
                courses: current.courses.filter((course) => course.id !== id),
              }
            : current,
      );
      void queryClient.invalidateQueries({ queryKey: courseKeys.all });
    },
  });
}

export function useUpdateOutline(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: OutlineEditInput) => updateOutline(id, input),
    onSuccess: (course) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(id),
        (current) => (current ? { ...current, course } : current),
      );
      void queryClient.invalidateQueries({
        queryKey: courseKeys.all,
        exact: true,
      });
    },
  });
}

export function useUpdateState(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CourseStateUpdateInput) => updateState(id, input),
    onSuccess: (course) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(id),
        (current) => {
          if (!current) return current;
          const completed = new Set(course.progress.completedUnits);
          return {
            ...current,
            course,
            progress: {
              ...current.progress,
              currentUnitId: course.progress.currentUnitId,
              completedUnits: [...course.progress.completedUnits],
              units: current.progress.units.map((unit) => ({
                ...unit,
                completed: completed.has(unit.unitId),
              })),
            },
          };
        },
      );
      void queryClient.invalidateQueries({
        queryKey: courseKeys.all,
        exact: true,
      });
    },
  });
}

export function useGenerateGlossary(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (regenerate: boolean) => generateGlossary(id, regenerate),
    onSuccess: (event) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(id),
        (current) => {
          if (!current) return current;
          if (current.activities.some((item) => item.id === event.id)) {
            return current;
          }
          return {
            ...current,
            activities: [...current.activities, event],
          };
        },
      );
    },
  });
}
