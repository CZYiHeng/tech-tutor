import { z, type ZodTypeAny } from "zod";
import {
  apiErrorSchema,
  checkAttemptInputSchema,
  checkAttemptResponseSchema,
  checkQuestionResponseSchema,
  checkSkipResponseSchema,
  courseDetailResponseSchema,
  courseListResponseSchema,
  courseResponseSchema,
  createCourseInputSchema,
  glossaryResponseSchema,
  healthResponseSchema,
  modelConnectionTestRequestSchema,
  modelConnectionTestResponseSchema,
  modelSettingsUpdateSchema,
  modelSettingsViewSchema,
  outlineEditInputSchema,
  promptRollbackInputSchema,
  promptSettingResponseSchema,
  promptSettingsListResponseSchema,
  promptSettingUpdateSchema,
  taskAttemptInputSchema,
  taskAttemptResponseSchema,
  taskSkipResponseSchema,
  taskSpecResponseSchema,
  courseStateUpdateInputSchema,
  createJobPlanInputSchema,
  jobPlanListResponseSchema,
  jobPlanResponseSchema,
  jobProblemCourseResponseSchema,
  type Course,
  type CheckAttemptInput,
  type CheckAttemptResponse,
  type CheckQuestion,
  type CheckSkipResponse,
  type CourseDetailResponse,
  type CourseListResponse,
  type CourseStateUpdateInput,
  type CreateJobPlanInput,
  type CreateCourseInput,
  type GlossaryResponse,
  type HealthResponse,
  type JobPlan,
  type JobPlanListResponse,
  type JobProblemCourseResponse,
  type ModelConnectionTestResponse,
  type ModelSettingsUpdate,
  type ModelSettingsView,
  type OutlineEditInput,
  type PromptRollbackInput,
  type PromptSettingResponse,
  type PromptSettingsListResponse,
  type PromptSettingUpdate,
  type TaskAttemptInput,
  type TaskAttemptResponse,
  type TaskSkipResponse,
  type TaskSpec,
} from "../../shared/index.js";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "发生未知错误，请稍后重试。";
}

export function resolveApiUrl(path: string): string {
  if (typeof window === "undefined") return path;
  try {
    return new URL(path, window.location.origin).toString();
  } catch {
    return path;
  }
}

export async function apiErrorFromResponse(
  response: Response,
): Promise<ApiClientError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const parsed = apiErrorSchema.safeParse(body);
  if (parsed.success) {
    return new ApiClientError(
      response.status,
      parsed.data.error.code,
      parsed.data.error.message,
    );
  }
  return new ApiClientError(
    response.status,
    "request_failed",
    `请求失败（${response.status}）`,
  );
}

async function fetchOrNetworkError(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetch(resolveApiUrl(path), init);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiClientError(
      0,
      "network_error",
      "无法连接服务器，请确认 TechTutor 服务正在运行。",
    );
  }
}

async function requestJson<TSchema extends ZodTypeAny>(
  path: string,
  init: RequestInit,
  schema: TSchema,
): Promise<z.infer<TSchema>> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  const response = await fetchOrNetworkError(path, { ...init, headers });

  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiClientError(
      response.status,
      "invalid_response",
      "服务器返回数据格式不正确",
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiClientError(
      response.status,
      "invalid_response",
      "服务器返回数据格式不正确",
    );
  }
  return parsed.data;
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson("/api/health", { signal }, healthResponseSchema);
}

export async function fetchModelSettings(
  signal?: AbortSignal,
): Promise<ModelSettingsView> {
  return requestJson(
    "/api/model-settings",
    { signal },
    modelSettingsViewSchema,
  );
}

export async function updateModelSettings(
  input: ModelSettingsUpdate,
): Promise<ModelSettingsView> {
  const body = modelSettingsUpdateSchema.parse(input);
  return requestJson(
    "/api/model-settings",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    modelSettingsViewSchema,
  );
}

export async function removeSavedModelSettings(): Promise<ModelSettingsView> {
  return requestJson(
    "/api/model-settings",
    { method: "DELETE" },
    modelSettingsViewSchema,
  );
}

export async function testModelConnection(
  signal?: AbortSignal,
): Promise<ModelConnectionTestResponse> {
  return requestJson(
    "/api/model-settings/test",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(modelConnectionTestRequestSchema.parse({})),
      signal,
    },
    modelConnectionTestResponseSchema,
  );
}

export async function fetchPromptSettings(
  signal?: AbortSignal,
): Promise<PromptSettingsListResponse> {
  return requestJson("/api/prompts", { signal }, promptSettingsListResponseSchema);
}

export async function fetchPromptDetail(
  id: string,
  version: string,
  signal?: AbortSignal,
): Promise<PromptSettingResponse> {
  return requestJson(
    `/api/prompts/${encodeURIComponent(id)}/${encodeURIComponent(version)}`,
    { signal },
    promptSettingResponseSchema,
  );
}

export async function updatePromptSetting(
  id: string,
  version: string,
  input: PromptSettingUpdate,
): Promise<PromptSettingResponse> {
  const body = promptSettingUpdateSchema.parse(input);
  return requestJson(
    `/api/prompts/${encodeURIComponent(id)}/${encodeURIComponent(version)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    promptSettingResponseSchema,
  );
}

export async function resetPromptSetting(
  id: string,
  version: string,
): Promise<PromptSettingResponse> {
  return requestJson(
    `/api/prompts/${encodeURIComponent(id)}/${encodeURIComponent(version)}`,
    { method: "DELETE" },
    promptSettingResponseSchema,
  );
}

export async function rollbackPromptSetting(
  id: string,
  version: string,
  input: PromptRollbackInput,
): Promise<PromptSettingResponse> {
  const body = promptRollbackInputSchema.parse(input);
  return requestJson(
    `/api/prompts/${encodeURIComponent(id)}/${encodeURIComponent(version)}/rollback`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    promptSettingResponseSchema,
  );
}

export async function fetchCourses(
  signal?: AbortSignal,
): Promise<CourseListResponse> {
  return requestJson("/api/courses", { signal }, courseListResponseSchema);
}

export async function fetchCourseDetail(
  id: string,
  signal?: AbortSignal,
): Promise<CourseDetailResponse> {
  return requestJson(
    `/api/courses/${encodeURIComponent(id)}`,
    { signal },
    courseDetailResponseSchema,
  );
}

export async function createCourse(input: CreateCourseInput): Promise<Course> {
  const body = createCourseInputSchema.parse(input);
  const response = await requestJson(
    "/api/courses",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    courseResponseSchema,
  );
  return response.course;
}

export async function updateOutline(
  id: string,
  input: OutlineEditInput,
): Promise<Course> {
  const body = outlineEditInputSchema.parse(input);
  const response = await requestJson(
    `/api/courses/${encodeURIComponent(id)}/outline`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    courseResponseSchema,
  );
  return response.course;
}

export async function updateState(
  id: string,
  input: CourseStateUpdateInput,
): Promise<Course> {
  const body = courseStateUpdateInputSchema.parse(input);
  const response = await requestJson(
    `/api/courses/${encodeURIComponent(id)}/state`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    courseResponseSchema,
  );
  return response.course;
}

export async function generateCheck(
  courseId: string,
  unitKind: string,
): Promise<CheckQuestion> {
  const response = await requestJson(
    `/api/courses/${encodeURIComponent(courseId)}/units/${unitKind}/check`,
    { method: "POST" },
    checkQuestionResponseSchema,
  );
  return response.check;
}

export async function submitCheckAttempt(
  courseId: string,
  checkId: string,
  input: CheckAttemptInput,
): Promise<CheckAttemptResponse> {
  const body = checkAttemptInputSchema.parse(input);
  return requestJson(
    `/api/courses/${encodeURIComponent(courseId)}/checks/${encodeURIComponent(checkId)}/attempts`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    checkAttemptResponseSchema,
  );
}

export async function skipCheck(
  courseId: string,
  unitKind: string,
): Promise<CheckSkipResponse> {
  return requestJson(
    `/api/courses/${encodeURIComponent(courseId)}/units/${unitKind}/skip`,
    { method: "POST" },
    checkSkipResponseSchema,
  );
}

export async function generateTask(
  courseId: string,
  unitKind: string,
): Promise<TaskSpec> {
  const response = await requestJson(
    `/api/courses/${encodeURIComponent(courseId)}/units/${unitKind}/task`,
    { method: "POST" },
    taskSpecResponseSchema,
  );
  return response.task;
}

export async function submitTaskAttempt(
  courseId: string,
  taskId: string,
  input: TaskAttemptInput,
): Promise<TaskAttemptResponse> {
  const body = taskAttemptInputSchema.parse(input);
  return requestJson(
    `/api/courses/${encodeURIComponent(courseId)}/tasks/${encodeURIComponent(taskId)}/attempts`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    taskAttemptResponseSchema,
  );
}

export async function skipTask(
  courseId: string,
  unitKind: string,
): Promise<TaskSkipResponse> {
  return requestJson(
    `/api/courses/${encodeURIComponent(courseId)}/units/${unitKind}/task/skip`,
    { method: "POST" },
    taskSkipResponseSchema,
  );
}

export async function generateGlossary(
  courseId: string,
  regenerate = false,
): Promise<GlossaryResponse["event"]> {
  const response = await requestJson(
    `/api/courses/${encodeURIComponent(courseId)}/glossary`,
    { method: regenerate ? "PUT" : "POST" },
    glossaryResponseSchema,
  );
  return response.event;
}

export async function deleteCourse(id: string): Promise<void> {
  const response = await fetchOrNetworkError(
    `/api/courses/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
}

export async function fetchJobPlans(
  signal?: AbortSignal,
): Promise<JobPlanListResponse> {
  return requestJson("/api/job-plans", { signal }, jobPlanListResponseSchema);
}

export async function fetchJobPlan(
  id: string,
  signal?: AbortSignal,
): Promise<JobPlan> {
  const response = await requestJson(
    `/api/job-plans/${encodeURIComponent(id)}`,
    { signal },
    jobPlanResponseSchema,
  );
  return response.plan;
}

export async function createJobPlan(
  input: CreateJobPlanInput,
): Promise<JobPlan> {
  const body = createJobPlanInputSchema.parse(input);
  const response = await requestJson(
    "/api/job-plans",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    jobPlanResponseSchema,
  );
  return response.plan;
}

export async function createJobProblemCourse(
  planId: string,
  problemId: string,
): Promise<JobProblemCourseResponse> {
  return requestJson(
    `/api/job-plans/${encodeURIComponent(planId)}/problems/${encodeURIComponent(problemId)}/course`,
    { method: "POST" },
    jobProblemCourseResponseSchema,
  );
}

export async function deleteJobPlan(id: string): Promise<void> {
  const response = await fetchOrNetworkError(
    `/api/job-plans/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
}
