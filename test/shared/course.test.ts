import { describe, expect, it } from "vitest";
import {
  UNIT_KINDS,
  courseSchema,
  outlineSectionsSchema,
} from "../../src/shared/index.js";

const sections = UNIT_KINDS.map((kind) => ({
  kind,
  title: `${kind} title`,
  focus: `${kind} focus`,
}));

const course = {
  schemaVersion: 1,
  id: "123e4567-e89b-12d3-a456-426614174000",
  technology: "Kafka",
  profile: { level: "beginner", goal: "能判断项目里何时该用" },
  outline: {
    title: "Kafka 入门",
    oneLine: "用于理解分布式事件流的入门课。",
    recognizedAs: "Apache Kafka（分布式事件流平台）",
    scope: "点对点消息与事件流的基本概念；不深入 Kafka Streams。",
    assumptions: ["学习者了解消息队列的基本概念。"],
    confidence: "high",
    sections,
  },
  outlineMeta: { model: "demo-model", promptId: "outline", promptVersion: "1" },
  progress: { currentUnitId: "problem", completedUnits: [] },
  createdAt: "2026-12-15T00:00:00.000Z",
  updatedAt: "2026-12-15T00:00:00.000Z",
};

describe("course contracts", () => {
  it("accepts a complete valid course", () => {
    const result = courseSchema.safeParse(course);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.outline.sections).toHaveLength(5);
    }
  });

  it("requires sections in the fixed kind order", () => {
    const reordered = sections.map((section, index) => ({
      ...section,
      kind: index === 0 ? "model" : index === 1 ? "problem" : section.kind,
    }));

    expect(outlineSectionsSchema.safeParse(reordered).success).toBe(false);
  });

  it("rejects missing or extra sections", () => {
    expect(outlineSectionsSchema.safeParse(sections.slice(0, 4)).success).toBe(false);
    expect(
      outlineSectionsSchema.safeParse([
        ...sections,
        { kind: "problem", title: "extra", focus: "extra" },
      ]).success,
    ).toBe(false);
  });

  it("does not allow duplicate completed units", () => {
    const result = courseSchema.safeParse({
      ...course,
      progress: { currentUnitId: "problem", completedUnits: ["problem", "problem"] },
    });

    expect(result.success).toBe(false);
  });

  it("defaults a missing learner goal to an empty string", () => {
    const result = courseSchema.parse({
      ...course,
      profile: { level: "basics" },
    });

    expect(result.profile.goal).toBe("");
  });

  it("rejects invalid ids, confidence and unknown units", () => {
    expect(courseSchema.safeParse({ ...course, id: "Bad_ID" }).success).toBe(false);
    expect(
      courseSchema.safeParse({
        ...course,
        outline: { ...course.outline, confidence: "very-high" },
      }).success,
    ).toBe(false);
    expect(
      courseSchema.safeParse({
        ...course,
        progress: { currentUnitId: "unknown", completedUnits: [] },
      }).success,
    ).toBe(false);
  });
});
