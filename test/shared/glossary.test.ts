import { describe, expect, it } from "vitest";
import {
  clientLearningEventSchema,
  glossaryEventSchema,
  glossaryResponseSchema,
  glossaryTermsSchema,
  learningEventSchema,
} from "../../src/shared/index.js";

const term = {
  term: "std::mutex",
  definition: "互斥量，用来保护临界区。",
  role: "让同一时刻只有一个线程进入被保护的代码。",
  problem: "避免多个线程无同步地修改同一份共享数据。",
};

const glossary = { terms: [term] };
const fingerprint = "a".repeat(64);

const event = {
  id: "123e4567-e89b-12d3-a456-426614174000",
  at: "2026-12-15T00:00:00.000Z",
  type: "glossary",
  data: glossary,
  meta: {
    model: "demo-model",
    promptId: "glossary",
    promptVersion: "1",
  },
};

describe("glossary contracts", () => {
  it("accepts well-formed terms and a course-level event", () => {
    expect(glossaryTermsSchema.safeParse(glossary).success).toBe(true);
    expect(glossaryEventSchema.safeParse(event).success).toBe(true);
    expect(learningEventSchema.safeParse(event).success).toBe(true);
    expect(clientLearningEventSchema.safeParse(event).success).toBe(true);
    expect(glossaryResponseSchema.safeParse({ event }).success).toBe(true);
  });

  it("accepts a source fingerprint on stored glossary events", () => {
    const fingerprinted = {
      ...event,
      data: { ...glossary, sourceFingerprint: fingerprint },
    };

    expect(glossaryEventSchema.safeParse(fingerprinted).success).toBe(true);
    expect(glossaryResponseSchema.safeParse({ event: fingerprinted }).success).toBe(
      true,
    );
    expect(
      glossaryEventSchema.safeParse({
        ...event,
        data: { ...glossary, sourceFingerprint: "not-a-fingerprint" },
      }).success,
    ).toBe(false);
  });

  it("rejects blank, overly long, or duplicate terms", () => {
    expect(
      glossaryTermsSchema.safeParse({
        terms: [{ ...term, definition: "   " }],
      }).success,
    ).toBe(false);
    expect(
      glossaryTermsSchema.safeParse({
        terms: [{ ...term, problem: "x".repeat(401) }],
      }).success,
    ).toBe(false);
    expect(
      glossaryTermsSchema.safeParse({
        terms: [term, { ...term, term: "  STD::MUTEX  " }],
      }).success,
    ).toBe(false);
  });

  it("rejects empty and oversized term lists", () => {
    expect(glossaryTermsSchema.safeParse({ terms: [] }).success).toBe(false);
    expect(
      glossaryTermsSchema.safeParse({
        terms: Array.from({ length: 21 }, (_, index) => ({
          ...term,
          term: `term-${index}`,
        })),
      }).success,
    ).toBe(false);
  });

  it("rejects unexpected fields on terms", () => {
    expect(
      glossaryTermsSchema.safeParse({
        terms: [{ ...term, extra: true }],
      }).success,
    ).toBe(false);
  });
});
