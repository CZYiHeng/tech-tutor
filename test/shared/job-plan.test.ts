import { describe, expect, it } from "vitest";
import {
  apiWarningSchema,
  createJobPlanInputSchema,
  jobAnalysisDraftSchema,
  jobPlanSchema,
  jobPlanSummarySchema,
  summarizeJobPlan,
  type CreateJobPlanInput,
  type JobPlan,
} from "../../src/shared/index.js";

const NOW = "2026-12-20T00:00:00.000Z";
const META = { model: "test-model", promptId: "job.analyze", promptVersion: "1" };
const SAMPLE_JD = "负责消息系统可靠性，处理消息积压与重复消费。";

const validInput: CreateJobPlanInput = {
  jobDescriptions: [SAMPLE_JD],
  level: "basics",
};

const draft = {
  targetRole: "后端开发工程师",
  summary: "岗位主要解决消息可靠性问题。",
  problems: [
    {
      title: "保证消息不丢失",
      description: "处理消息积压与重复消费。",
      whyItMatters: "消息可靠性影响下游链路。",
      learningGoal: "能判断 Kafka 的消息可靠性取舍。",
      primaryTechnology: "Kafka",
      skills: ["Kafka"],
      priority: "high",
      evidence: [{ jobIndex: 0, quote: SAMPLE_JD }],
    },
  ],
};

const plan: JobPlan = {
  schemaVersion: 1,
  id: "job-plan-0001",
  level: "basics",
  jobDescriptions: [SAMPLE_JD],
  analysis: {
    targetRole: draft.targetRole,
    summary: draft.summary,
    problems: [{ ...draft.problems[0]!, id: "job-problem-0001" }],
    meta: META,
  },
  courseLinks: [],
  createdAt: NOW,
  updatedAt: NOW,
};

describe("job plan contracts", () => {
  it("validates and trims job plan inputs", () => {
    const parsed = createJobPlanInputSchema.parse({
      jobDescriptions: [`  ${SAMPLE_JD}  `],
      level: "basics",
    });
    expect(parsed.jobDescriptions).toEqual([SAMPLE_JD]);
    expect(
      createJobPlanInputSchema.safeParse({
        ...validInput,
        jobDescriptions: ["   "],
      }).success,
    ).toBe(false);
    expect(
      createJobPlanInputSchema.safeParse({
        ...validInput,
        jobDescriptions: Array.from({ length: 6 }, () => SAMPLE_JD),
      }).success,
    ).toBe(false);
    expect(
      createJobPlanInputSchema.safeParse({
        ...validInput,
        jobDescriptions: ["a".repeat(6000), "b".repeat(6000), "c".repeat(1)],
      }).success,
    ).toBe(false);
    expect(
      createJobPlanInputSchema.safeParse({
        ...validInput,
        unexpected: true,
      }).success,
    ).toBe(false);
  });

  it("requires grounded evidence for every analyzed problem", () => {
    expect(jobAnalysisDraftSchema.safeParse(draft).success).toBe(true);
    expect(
      jobAnalysisDraftSchema.safeParse({
        ...draft,
        problems: [{ ...draft.problems[0]!, evidence: [] }],
      }).success,
    ).toBe(false);
    expect(
      jobAnalysisDraftSchema.safeParse({
        ...draft,
        problems: [{ ...draft.problems[0]!, priority: "urgent" }],
      }).success,
    ).toBe(false);
  });

  it("validates stored plans and their course links", () => {
    expect(jobPlanSchema.safeParse(plan).success).toBe(true);
    expect(
      jobPlanSchema.safeParse({
        ...plan,
        courseLinks: [
          {
            problemId: "job-problem-0001",
            courseId: "course-0001",
            createdAt: NOW,
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      jobPlanSchema.safeParse({
        ...plan,
        courseLinks: [
          {
            problemId: "job-problem-9999",
            courseId: "course-0001",
            createdAt: NOW,
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      jobPlanSchema.safeParse({
        ...plan,
        courseLinks: [
          {
            problemId: "job-problem-0001",
            courseId: "course-0001",
            createdAt: NOW,
          },
          {
            problemId: "job-problem-0001",
            courseId: "course-0002",
            createdAt: NOW,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("builds a list summary without raw job descriptions", () => {
    const parsed = jobPlanSchema.parse(plan);
    const summary = summarizeJobPlan(parsed);
    expect(jobPlanSummarySchema.parse(summary)).toEqual(summary);
    expect(summary).toMatchObject({
      id: plan.id,
      targetRole: draft.targetRole,
      problemCount: 1,
      linkedCourseCount: 0,
    });
    expect("jobDescriptions" in summary).toBe(false);
  });

  it("accepts the job plan warning code", () => {
    expect(
      apiWarningSchema.safeParse({
        code: "corrupt_job_plan",
        file: "job-plans/job-plan-0001/plan.json",
        message: "数据损坏",
      }).success,
    ).toBe(true);
  });
});
