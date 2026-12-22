import { describe, expect, it } from "vitest";
import {
  UNIT_KINDS,
  apiErrorSchema,
  chatRequestSchema,
  checkQuestionResponseSchema,
  createCourseInputSchema,
  healthResponseSchema,
  outlineEditInputSchema,
  streamEventSchemas,
} from "../../src/shared/index.js";

const sections = UNIT_KINDS.map((kind) => ({
  kind,
  title: `${kind} title`,
  focus: `${kind} focus`,
}));

describe("api contracts", () => {
  it("validates the default error shape", () => {
    expect(apiErrorSchema.safeParse({ error: { code: "x", message: "说明" } }).success).toBe(true);
    expect(apiErrorSchema.safeParse({ error: { code: "", message: "说明" } }).success).toBe(false);
  });

  it("validates health configuration without exposing credentials", () => {
    expect(
      healthResponseSchema.safeParse({
        status: "ok",
        configured: true,
        model: "gpt-test",
      }).success,
    ).toBe(true);
    expect(
      healthResponseSchema.safeParse({
        status: "ok",
        configured: false,
        model: null,
      }).success,
    ).toBe(true);
    expect(
      healthResponseSchema.safeParse({
        status: "ok",
        configured: true,
        model: null,
      }).success,
    ).toBe(false);
    expect(
      healthResponseSchema.safeParse({
        status: "ok",
        configured: false,
        model: null,
        apiKey: "secret",
      }).success,
    ).toBe(false);
  });

  it("accepts the course creation input and defaults the goal", () => {
    const parsed = createCourseInputSchema.parse({
      technology: "Kafka",
      profile: { level: "beginner" },
    });

    expect(parsed.profile.goal).toBe("");
    expect(createCourseInputSchema.safeParse({
      technology: "Kafka",
      profile: { level: "beginner" },
      extra: true,
    }).success).toBe(false);
  });

  it("accepts only the five ordered outline sections for editing", () => {
    expect(outlineEditInputSchema.safeParse({ sections }).success).toBe(true);

    const reordered = sections.map((section, index) => ({
      ...section,
      kind: index === 0 ? "model" : index === 1 ? "problem" : section.kind,
    }));
    expect(outlineEditInputSchema.safeParse({ sections: reordered }).success).toBe(false);
  });

  it("validates and trims chat questions", () => {
    expect(chatRequestSchema.parse({ question: "  为什么？  " }).question).toBe(
      "为什么？",
    );
    expect(chatRequestSchema.safeParse({ question: "   " }).success).toBe(false);
    expect(chatRequestSchema.safeParse({ question: "问题", extra: true }).success).toBe(
      false,
    );
    expect(
      chatRequestSchema.safeParse({ question: "问题", unit: "problem" }).success,
    ).toBe(true);
    expect(
      chatRequestSchema.safeParse({ question: "问题", unit: "unknown" }).success,
    ).toBe(false);
  });

  it("does not allow hidden reference points in the check response contract", () => {
    const check = {
      checkId: "check-test-0001",
      question: "为什么？",
      criteria: ["说清原因"],
    };
    expect(checkQuestionResponseSchema.safeParse({ check }).success).toBe(true);
    expect(
      checkQuestionResponseSchema.safeParse({
        check: { ...check, referencePoints: ["隐藏要点"] },
      }).success,
    ).toBe(false);
  });

  it("validates SSE payloads", () => {
    expect(streamEventSchemas.delta.safeParse({ text: "一段文字" }).success).toBe(true);
    expect(streamEventSchemas.delta.safeParse({ text: 123 }).success).toBe(false);
    expect(streamEventSchemas.error.safeParse({ code: "bad_request", message: "请求无效" }).success).toBe(true);

    const done = streamEventSchemas.done.safeParse({
      event: {
        id: "123e4567-e89b-12d3-a456-426614174000",
        at: "2026-12-15T00:00:00.000Z",
        unitId: "problem",
        type: "explanation",
        data: { content: "讲解正文" },
        meta: { model: "demo-model", promptId: "explain", promptVersion: "1" },
      },
      html: "<p>讲解正文</p>",
    });
    expect(done.success).toBe(true);
    expect(streamEventSchemas.done.safeParse({ event: null, html: "" }).success).toBe(false);
  });
});
