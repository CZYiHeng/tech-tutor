export type ServiceErrorCode =
  | "outline_locked"
  | "generation_in_progress"
  | "course_not_found"
  | "explanation_exists"
  | "explanation_required"
  | "check_not_found"
  | "task_not_found"
  | "model_api_key_required"
  | "model_settings_write_failed"
  | "focus_target_not_found"
  | "focus_plan_required"
  | "focus_context_missing"
  | "example_task_required"
  | "example_attempt_required"
  | "prompt_not_found"
  | "prompt_file_set_mismatch"
  | "prompt_revision_not_found"
  | "prompt_settings_write_failed"
  | "job_plan_not_found"
  | "job_problem_not_found"
  | "job_generation_in_progress";

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;

  constructor(code: ServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ServiceError";
    this.code = code;
  }
}
