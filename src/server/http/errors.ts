import { ZodError } from "zod";
import { MODEL_NOT_CONFIGURED_MESSAGE } from "../../shared/index.js";
import { ModelError, type ModelErrorCode } from "../ai/model-runner.js";
import { JobAnalysisError, OutlineGenerationError } from "../ai/tutor-ai.js";
import { ServiceError } from "../services/errors.js";
import { StoreError } from "../store/contracts.js";
import { JobPlanStoreError } from "../store/job-plan-store.js";

export interface HttpErrorPayload {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

const modelErrorResponses: Readonly<
  Record<ModelErrorCode, { status: number; code: string; message: string }>
> = {
  not_configured: {
    status: 503,
    code: "model_not_configured",
    message: MODEL_NOT_CONFIGURED_MESSAGE,
  },
  invalid_request: {
    status: 500,
    code: "model_invalid_request",
    message: "模型调用参数无效",
  },
  auth: { status: 502, code: "model_auth", message: "模型服务鉴权失败" },
  rate_limit: {
    status: 429,
    code: "model_rate_limit",
    message: "模型请求过于频繁，请稍后重试",
  },
  timeout: { status: 504, code: "model_timeout", message: "模型请求超时" },
  aborted: { status: 499, code: "model_aborted", message: "模型请求已取消" },
  network: { status: 502, code: "model_network", message: "无法连接模型服务" },
  provider: { status: 502, code: "model_provider", message: "模型服务调用失败" },
  invalid_response: {
    status: 502,
    code: "model_invalid_response",
    message: "模型返回内容不符合要求",
  },
};

function zodErrorMessage(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "请求数据无效";
  const path = issue.path.join(".");
  return `请求数据无效：${path ? `${path} ` : ""}${issue.message}`;
}

function statusErrorPayload(error: unknown): HttpErrorPayload | null {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return null;
  }
  const status = (error as { status?: unknown }).status;
  if (typeof status !== "number" || status < 400 || status >= 600) {
    return null;
  }
  if (status === 413) {
    return { status, code: "payload_too_large", message: "请求内容过大" };
  }
  if (status >= 400 && status < 500) {
    return { status, code: "bad_request", message: "请求无效" };
  }
  return { status: 500, code: "internal_error", message: "服务器内部错误" };
}

/**
 * 把领域错误映射为 HTTP 状态和稳定错误码。响应不包含供应商原文、
 * 请求体或文件系统路径。
 */
export function mapError(error: unknown): HttpErrorPayload {
  if (error instanceof ZodError) {
    return { status: 400, code: "bad_request", message: zodErrorMessage(error) };
  }

  if (error instanceof StoreError) {
    switch (error.code) {
      case "invalid_id":
        return { status: 400, code: "invalid_id", message: "课程 ID 不合法" };
      case "invalid_course":
        return { status: 500, code: "invalid_course", message: "课程数据无效" };
      case "course_exists":
        return { status: 409, code: "course_exists", message: "课程已存在" };
      case "course_not_found":
        return { status: 404, code: "course_not_found", message: "课程不存在" };
      case "course_corrupt":
        return { status: 500, code: "course_corrupt", message: "课程数据损坏" };
      case "invalid_event":
        return { status: 500, code: "invalid_event", message: "事件数据无效" };
      case "io_error":
        return { status: 500, code: "io_error", message: "文件读写失败" };
    }
  }

  if (error instanceof ModelError) {
    return modelErrorResponses[error.code];
  }

  if (error instanceof OutlineGenerationError) {
    return {
      status: 502,
      code: "outline_invalid",
      message: error.message,
    };
  }

  if (error instanceof JobAnalysisError) {
    return {
      status: 502,
      code: "job_analysis_invalid",
      message: error.message,
    };
  }

  if (error instanceof JobPlanStoreError) {
    switch (error.code) {
      case "invalid_id":
        return { status: 400, code: "invalid_id", message: "岗位计划 ID 不合法" };
      case "invalid_job_plan":
        return { status: 500, code: "invalid_job_plan", message: "岗位计划数据无效" };
      case "job_plan_exists":
        return { status: 409, code: "job_plan_exists", message: "岗位计划已存在" };
      case "job_plan_not_found":
        return { status: 404, code: "job_plan_not_found", message: "岗位学习计划不存在" };
      case "job_plan_corrupt":
        return { status: 500, code: "job_plan_corrupt", message: "岗位计划数据损坏" };
      case "job_plan_io_error":
        return { status: 500, code: "job_plan_io_error", message: "岗位计划文件读写失败" };
    }
  }

  if (error instanceof ServiceError) {
    switch (error.code) {
      case "outline_locked":
        return {
          status: 409,
          code: "outline_locked",
          message: "课程已有学习内容，不能再修改大纲",
        };
      case "generation_in_progress":
        return {
          status: 409,
          code: "generation_in_progress",
          message: "课程正在生成内容，请稍后再试",
        };
      case "course_not_found":
        return {
          status: 404,
          code: "course_not_found",
          message: "课程不存在",
        };
      case "explanation_exists":
        return {
          status: 409,
          code: "explanation_exists",
          message: "该单元已有讲解",
        };
      case "explanation_required":
        return {
          status: 409,
          code: "explanation_required",
          message: "请先生成当前单元的讲解",
        };
      case "check_not_found":
        return {
          status: 404,
          code: "check_not_found",
          message: "自检不存在",
        };
      case "task_not_found":
        return {
          status: 404,
          code: "task_not_found",
          message: "设计文档任务不存在",
        };
      case "model_api_key_required":
        return {
          status: 400,
          code: "model_api_key_required",
          message:
            "更换 API 地址后需要重新填写 API Key，或明确选择不使用 API Key。",
        };
      case "model_settings_write_failed":
        return {
          status: 500,
          code: "model_settings_write_failed",
          message: "写入模型设置失败，请检查数据目录权限。",
        };
      case "focus_target_not_found":
        return {
          status: 404,
          code: "focus_target_not_found",
          message: "找不到对应的自检反馈或评分标准。",
        };
      case "focus_plan_required":
        return {
          status: 409,
          code: "focus_plan_required",
          message: "这条自检反馈没有学习计划，请重新提交自检。",
        };
      case "focus_context_missing":
        return {
          status: 409,
          code: "focus_context_missing",
          message: "这条自检反馈缺少生成微课所需的题目或讲解，请重新生成自检或讲解。",
        };
      case "example_task_required":
        return {
          status: 409,
          code: "example_task_required",
          message: "请先生成当前单元的设计文档任务。",
        };
      case "example_attempt_required":
        return {
          status: 409,
          code: "example_attempt_required",
          message: "请先提交一次设计文档并查看评审，再查看示例。",
        };
      case "prompt_not_found":
        return {
          status: 404,
          code: "prompt_not_found",
          message: "提示词不存在",
        };
      case "prompt_file_set_mismatch":
        return {
          status: 400,
          code: "prompt_file_set_mismatch",
          message: "提交的提示词文件与当前版本不匹配",
        };
      case "prompt_revision_not_found":
        return {
          status: 404,
          code: "prompt_revision_not_found",
          message: "提示词历史版本不存在",
        };
      case "prompt_settings_write_failed":
        return {
          status: 500,
          code: "prompt_settings_write_failed",
          message: "写入提示词设置失败，请检查数据目录权限",
        };
      case "job_plan_not_found":
        return {
          status: 404,
          code: "job_plan_not_found",
          message: "岗位学习计划不存在",
        };
      case "job_problem_not_found":
        return {
          status: 404,
          code: "job_problem_not_found",
          message: "岗位问题不存在",
        };
      case "job_generation_in_progress":
        return {
          status: 409,
          code: "job_generation_in_progress",
          message: "岗位计划正在生成内容，请稍后再试",
        };
    }
    return { status: 500, code: "internal_error", message: "服务器内部错误" };
  }

  return (
    statusErrorPayload(error) ?? {
      status: 500,
      code: "internal_error",
      message: "服务器内部错误",
    }
  );
}
