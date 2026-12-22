import { describe, expect, it } from "vitest";
import {
  checkDefinitionSchema,
  checkQuestionSchema,
  checkReviewResultSchema,
  clientLearningEventSchema,
  focusLessonRequestSchema,
  learningEventSchema,
  reviewRequestSchema,
  reviewResultSchema,
  reviewResultWithPlanSchema,
  submissionSchema,
  taskDefinitionSchema,
  taskSpecSchema,
} from "../../src/shared/index.js";

const base = {
  id: "123e4567-e89b-12d3-a456-426614174000",
  at: "2026-12-15T00:00:00.000Z",
  unitId: "problem",
};

const meta = {
  model: "demo-model",
  promptId: "check.review",
  promptVersion: "1",
};

const checkId = "123e4567-e89b-12d3-a456-426614174001";

const check = {
  checkId,
  question: "Kafka 解决的是什么问题？",
  criteria: ["说清问题背景", "说清旧办法为何不够"],
  referencePoints: ["异步解耦", "削峰", "日志型持久化"],
};

const review = {
  overall: "partial",
  criteria: [
    {
      criterion: "说清问题背景",
      result: "met",
      evidence: "答案提到消息积压。",
      comment: "背景说清了。",
    },
    {
      criterion: "说清旧办法为何不够",
      result: "missing",
      evidence: "答案没有比较旧方案。",
      comment: "需要补充与队列/数据库轮询的对比。",
    },
  ],
  feedback: "前半部分清楚，缺少对旧方案的对比。",
  nextStep: "补充一个不用 Kafka 时的具体方案及其问题。",
};

describe("learning contracts", () => {
  it("validates text submissions and rejects blanks or long content", () => {
    expect(submissionSchema.safeParse({ type: "text", content: "我的答案" }).success).toBe(true);
    expect(submissionSchema.safeParse({ type: "text", content: "   " }).success).toBe(false);
    expect(
      submissionSchema.safeParse({ type: "text", content: "a".repeat(8001) }).success,
    ).toBe(false);
    expect(
      submissionSchema.safeParse({ type: "document", content: "设计文档" }).success,
    ).toBe(true);
    expect(
      submissionSchema.safeParse({
        type: "document",
        content: "a".repeat(12001),
      }).success,
    ).toBe(false);
  });

  it("validates a structured review result", () => {
    expect(reviewResultSchema.safeParse(review).success).toBe(true);
    expect(
      reviewResultSchema.safeParse({
        ...review,
        criteria: [{ ...review.criteria[0], evidence: "" }],
      }).success,
    ).toBe(false);
  });

  it("accepts legacy reviews but requires learning plans for new reviews", () => {
    expect(reviewResultWithPlanSchema.safeParse(review).success).toBe(false);

    const planned = {
      ...review,
      criteria: review.criteria.map((criterion) => ({
        ...criterion,
        learningPlan:
          criterion.result === "met"
            ? "把这条结论迁移到一个新的场景，并说明前提是否仍然成立。"
            : "先补看旧方案对比，再用一个具体例子说明为什么需要异步解耦。",
      })),
    };
    expect(reviewResultSchema.safeParse(planned).success).toBe(true);
    expect(reviewResultWithPlanSchema.safeParse(planned).success).toBe(true);
    expect(
      reviewResultWithPlanSchema.safeParse({
        ...planned,
        criteria: planned.criteria.map((criterion) => ({
          ...criterion,
          learningPlan: "   ",
        })),
      }).success,
    ).toBe(false);
  });

  it("keeps reference answers optional for old reviews but requires them for new self-check reviews", () => {
    expect(reviewResultSchema.safeParse(review).success).toBe(true);
    expect(reviewResultSchema.safeParse(review).data).not.toHaveProperty(
      "referenceAnswer",
    );

    const planned = {
      ...review,
      criteria: review.criteria.map((criterion) => ({
        ...criterion,
        learningPlan: "把这条结论迁移到一个新的场景，并说明前提是否仍然成立。",
      })),
    };
    expect(reviewResultWithPlanSchema.safeParse(planned).success).toBe(true);
    expect(checkReviewResultSchema.safeParse(planned).success).toBe(false);

    const withAnswer = {
      ...planned,
      referenceAnswer: "一份完整的参考作答，按评分标准逐条说明结论、原因和边界。",
    };
    expect(checkReviewResultSchema.safeParse(withAnswer).success).toBe(true);
    expect(
      checkReviewResultSchema.safeParse({
        ...withAnswer,
        referenceAnswer: "   ",
      }).success,
    ).toBe(false);
    expect(
      checkReviewResultSchema.safeParse({
        ...withAnswer,
        referenceAnswer: "字".repeat(8001),
      }).success,
    ).toBe(false);
  });

  it("validates a review request with criterion, submission and optional context", () => {
    const result = reviewRequestSchema.safeParse({
      criteria: check.criteria,
      referencePoints: check.referencePoints,
      submission: { type: "text", content: "我的答案" },
      context: "当前单元：problem",
    });

    expect(result.success).toBe(true);
    expect(
      reviewRequestSchema.safeParse({
        criteria: [],
        submission: { type: "text", content: "我的答案" },
      }).success,
    ).toBe(false);
  });

  it("keeps reference points out of the client check question", () => {
    expect(checkDefinitionSchema.safeParse(check).success).toBe(true);
    expect(checkQuestionSchema.safeParse(check).success).toBe(false);

    const visible = { checkId, question: check.question, criteria: check.criteria };
    expect(checkQuestionSchema.safeParse(visible).success).toBe(true);
  });

  it("keeps task reference points server-side and validates task specs", () => {
    const taskId = "123e4567-e89b-12d3-a456-426614174002";
    const spec = {
      taskId,
      title: "设计一个方案",
      goal: "为给定场景设计处理方案。",
      deliverable: "一份设计文档。",
      constraints: ["不运行代码"],
      hints: ["先列约束"],
      criteria: ["说明目标", "说明取舍"],
    };
    const definition = {
      ...spec,
      referencePoints: ["目标与边界", "替代方案与代价"],
    };

    expect(taskSpecSchema.safeParse(spec).success).toBe(true);
    expect(taskDefinitionSchema.safeParse(definition).success).toBe(true);
    expect(taskSpecSchema.safeParse(definition).success).toBe(false);

    const storedEvent = {
      ...base,
      type: "task.definition",
      data: definition,
      meta: { ...meta, promptId: "task.define" },
    };
    expect(learningEventSchema.safeParse(storedEvent).success).toBe(true);
    expect(clientLearningEventSchema.safeParse(storedEvent).success).toBe(false);
    expect(
      clientLearningEventSchema.safeParse({
        ...storedEvent,
        data: spec,
      }).success,
    ).toBe(true);
    expect(
      learningEventSchema.safeParse({
        ...base,
        type: "task.attempt",
        data: {
          taskId,
          submission: { type: "document", content: "设计文档" },
          review,
        },
        meta: { ...meta, promptId: "task.review" },
      }).success,
    ).toBe(true);
    expect(
      learningEventSchema.safeParse({
        ...base,
        type: "task.skip",
        data: { taskId: null },
      }).success,
    ).toBe(true);
  });

  it("rejects reference points in client events but keeps them in stored events", () => {
    const storedEvent = {
      ...base,
      type: "check.definition",
      data: check,
      meta,
    };
    const visibleEvent = {
      ...storedEvent,
      data: { checkId, question: check.question, criteria: check.criteria },
    };

    expect(learningEventSchema.safeParse(storedEvent).success).toBe(true);
    expect(clientLearningEventSchema.safeParse(storedEvent).success).toBe(false);
    expect(clientLearningEventSchema.safeParse(visibleEvent).success).toBe(true);
  });

  it("keeps chat events and skip events well-formed", () => {
    const chatEvent = {
      ...base,
      type: "chat",
      data: {
        user: { content: "为什么需要分区？" },
        assistant: { content: "分区用于并行和扩展。" },
      },
      meta: { model: "demo-model", promptId: "chat", promptVersion: "1" },
    };

    expect(learningEventSchema.safeParse(chatEvent).success).toBe(true);
    expect(
      learningEventSchema.safeParse({
        ...chatEvent,
        data: { ...chatEvent.data, user: { content: "   " } },
      }).success,
    ).toBe(false);
    expect(
      learningEventSchema.safeParse({
        ...base,
        type: "check.skip",
        data: { checkId: null },
      }).success,
    ).toBe(true);
  });

  it("validates focus lesson requests and events", () => {
    expect(
      focusLessonRequestSchema.safeParse({
        attemptId: checkId,
        criterionIndex: 0,
      }).success,
    ).toBe(true);
    expect(
      focusLessonRequestSchema.safeParse({
        attemptId: checkId,
        criterionIndex: 12,
      }).success,
    ).toBe(false);

    const focusEvent = {
      ...base,
      type: "focus.lesson",
      data: {
        attemptId: checkId,
        criterionIndex: 0,
        mode: "extend",
        criterion: "说清问题背景",
        learningPlan: "把这条结论迁移到另一个排队场景。",
        content: "## 学习目标\n\n已生成微课。",
      },
      meta: {
        model: "demo-model",
        promptId: "focus.lesson",
        promptVersion: "1",
      },
    };
    expect(learningEventSchema.safeParse(focusEvent).success).toBe(true);
    expect(clientLearningEventSchema.safeParse(focusEvent).success).toBe(true);
    expect(
      learningEventSchema.safeParse({
        ...focusEvent,
        data: { ...focusEvent.data, mode: "unknown" },
      }).success,
    ).toBe(false);
  });

  it("validates example events linked to a design document task", () => {
    const exampleEvent = {
      ...base,
      type: "example",
      data: {
        taskId: checkId,
        content: "## 完整示例\n\n已生成示例。",
      },
      meta: {
        model: "demo-model",
        promptId: "example",
        promptVersion: "1",
      },
    };
    expect(learningEventSchema.safeParse(exampleEvent).success).toBe(true);
    expect(clientLearningEventSchema.safeParse(exampleEvent).success).toBe(true);
    expect(
      learningEventSchema.safeParse({
        ...exampleEvent,
        data: { taskId: checkId, content: "" },
      }).success,
    ).toBe(false);
    expect(
      learningEventSchema.safeParse({
        ...exampleEvent,
        data: { taskId: "short", content: "示例" },
      }).success,
    ).toBe(false);
  });

  it("rejects unknown event types", () => {
    expect(
      learningEventSchema.safeParse({
        ...base,
        type: "example.activity",
        data: {},
        meta,
      }).success,
    ).toBe(false);
  });
});
