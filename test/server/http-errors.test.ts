import { describe, expect, it } from "vitest";
import {
  ModelError,
  OutlineGenerationError,
  type ModelErrorCode,
} from "../../src/server/ai/index.js";
import { mapError } from "../../src/server/http/errors.js";
import { ServiceError } from "../../src/server/services/errors.js";
import {
  StoreError,
  type StoreErrorCode,
} from "../../src/server/store/contracts.js";
import { createCourseInputSchema } from "../../src/shared/index.js";

describe("mapError", () => {
  it("maps model errors to stable status codes", () => {
    const cases: ReadonlyArray<[ModelErrorCode, number, string]> = [
      ["not_configured", 503, "model_not_configured"],
      ["invalid_request", 500, "model_invalid_request"],
      ["auth", 502, "model_auth"],
      ["rate_limit", 429, "model_rate_limit"],
      ["timeout", 504, "model_timeout"],
      ["aborted", 499, "model_aborted"],
      ["network", 502, "model_network"],
      ["provider", 502, "model_provider"],
      ["invalid_response", 502, "model_invalid_response"],
    ];

    for (const [code, status, expectedCode] of cases) {
      expect(mapError(new ModelError(code, "message"))).toMatchObject({
        status,
        code: expectedCode,
      });
    }
  });

  it("maps store errors", () => {
    const cases: ReadonlyArray<[StoreErrorCode, number, string]> = [
      ["invalid_id", 400, "invalid_id"],
      ["invalid_course", 500, "invalid_course"],
      ["course_exists", 409, "course_exists"],
      ["course_not_found", 404, "course_not_found"],
      ["course_corrupt", 500, "course_corrupt"],
      ["invalid_event", 500, "invalid_event"],
      ["io_error", 500, "io_error"],
    ];

    for (const [code, status, expectedCode] of cases) {
      expect(mapError(new StoreError(code, "message"))).toMatchObject({
        status,
        code: expectedCode,
      });
    }
  });

  it("maps service and outline failures", () => {
    expect(mapError(new ServiceError("outline_locked", "locked"))).toMatchObject({
      status: 409,
      code: "outline_locked",
    });
    expect(
      mapError(new ServiceError("generation_in_progress", "busy")),
    ).toMatchObject({ status: 409, code: "generation_in_progress" });
    expect(
      mapError(new ServiceError("course_not_found", "missing")),
    ).toMatchObject({ status: 404, code: "course_not_found" });
    expect(
      mapError(new ServiceError("explanation_exists", "exists")),
    ).toMatchObject({ status: 409, code: "explanation_exists" });
    expect(
      mapError(new ServiceError("explanation_required", "required")),
    ).toMatchObject({ status: 409, code: "explanation_required" });
    expect(mapError(new ServiceError("check_not_found", "missing"))).toMatchObject({
      status: 404,
      code: "check_not_found",
    });
    expect(
      mapError(new ServiceError("model_api_key_required", "required")),
    ).toMatchObject({
      status: 400,
      code: "model_api_key_required",
    });
    expect(
      mapError(new ServiceError("model_settings_write_failed", "write failed")),
    ).toMatchObject({
      status: 500,
      code: "model_settings_write_failed",
    });
    expect(mapError(new OutlineGenerationError(["bad"]))).toMatchObject({
      status: 502,
      code: "outline_invalid",
    });
  });

  it("maps validation and body parser errors", () => {
    const result = createCourseInputSchema.safeParse({ technology: "" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const mapped = mapError(result.error);
      expect(mapped).toMatchObject({ status: 400, code: "bad_request" });
      expect(mapped.message).toContain("请求数据无效");
    }

    expect(
      mapError(Object.assign(new SyntaxError("bad json"), { status: 400 })),
    ).toEqual({ status: 400, code: "bad_request", message: "请求无效" });
    expect(
      mapError(Object.assign(new Error("too large"), { status: 413 })),
    ).toEqual({ status: 413, code: "payload_too_large", message: "请求内容过大" });
    expect(mapError(new Error("unexpected"))).toEqual({
      status: 500,
      code: "internal_error",
      message: "服务器内部错误",
    });
  });
});
