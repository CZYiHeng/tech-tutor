import { describe, expect, it } from "vitest";
import { renderCourseMarkdown } from "../../src/server/export-markdown.js";
import { toClientLearningEvents } from "../../src/server/projection.js";
import { deriveCourseProgress } from "../../src/server/store/index.js";
import type { LearningEvent, ReviewResult } from "../../src/shared/index.js";
import {
  makeCheckAttemptEvent,
  makeCheckDefinitionEvent,
  makeCheckSkipEvent,
  makeChatEvent,
  makeCourse,
  makeExampleEvent,
  makeExplanationEvent,
  makeFocusLessonEvent,
  makeGlossaryEvent,
  makeTaskAttemptEvent,
  makeTaskDefinitionEvent,
  makeTaskSkipEvent,
} from "./fixtures.js";

const COURSE_ID = "course-export-0001";

describe("renderCourseMarkdown", () => {
  it("renders all five units, learning records, and safe AI feedback labels", () => {
    const course = makeCourse(COURSE_ID, {
      progress: { currentUnitId: "problem", completedUnits: ["problem"] },
    });
    const checkDefinition = makeCheckDefinitionEvent("problem");
    if (checkDefinition.type !== "check.definition") {
      throw new Error("unexpected event type");
    }
    const events = [
      makeExplanationEvent("problem"),
      makeChatEvent("problem"),
      checkDefinition,
      makeCheckAttemptEvent("problem", checkDefinition.data.checkId),
      makeCheckSkipEvent("problem", checkDefinition.data.checkId),
      makeExplanationEvent("mechanism"),
    ];
    const progress = deriveCourseProgress(course, events);

    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress,
    });

    expect(markdown).toContain("# Kafka 入门");
    expect(markdown).toContain("## 课程大纲");
    expect(markdown.match(/^### 单元 /gm)).toHaveLength(5);
    for (const kind of ["problem", "model", "mechanism", "implementation", "boundary"]) {
      expect(markdown).toContain(`${kind} title`);
    }
    expect(markdown).toContain("一段讲解");
    expect(markdown).toContain("为什么需要分区？");
    expect(markdown).toContain("分区用于并行和扩展。");
    expect(markdown).toContain("Kafka 解决的是什么问题？");
    expect(markdown).toContain("说清旧办法为何不够");
    expect(markdown).toContain("第 1 次尝试");
    expect(markdown).toContain("我的答案");
    expect(markdown).toContain("AI 反馈（按评分标准，不是客观验证）");
    expect(markdown).toContain("还需要补充旧方案的对比。");
    expect(markdown).not.toContain("已跳过自检。");
    expect(markdown).toContain("不是客观验证");

    expect(markdown).not.toContain("referencePoints");
    for (const point of checkDefinition.data.referencePoints) {
      expect(markdown).not.toContain(point);
    }
  });

  it("keeps every unit and notes damaged event records", () => {
    const course = makeCourse(COURSE_ID);
    const markdown = renderCourseMarkdown({
      course,
      activities: [],
      progress: deriveCourseProgress(course, []),
      warnings: [
        {
          code: "corrupt_event",
          file: "courses/course-export-0001/activities.jsonl",
          line: 2,
          message: "事件不是合法 JSON",
        },
      ],
    });

    expect(markdown.match(/^### 单元 /gm)).toHaveLength(5);
    expect(markdown).toContain("_尚未生成讲解。_");
    expect(markdown).toContain("_尚未生成自检。_");
    expect(markdown).toContain("1 条损坏的事件记录");
  });

  it("includes per-criterion learning plans in review feedback", () => {
    const course = makeCourse(COURSE_ID);
    const attempt = makeCheckAttemptEvent("problem", "check-export-0001");
    if (attempt.type !== "check.attempt") {
      throw new Error("unexpected event type");
    }
    const review: ReviewResult = {
      ...attempt.data.review,
      criteria: [
        {
          ...attempt.data.review.criteria[0],
          criterion: "说清问题背景",
          result: "met",
          learningPlan: "把消息积压场景迁移到日志系统，比较两者的处理方式。",
        },
        {
          ...attempt.data.review.criteria[0],
          criterion: "说清旧办法为何不够",
          result: "missing",
          learningPlan: "先对比同步调用和异步解耦，再补齐旧办法的具体代价。",
        },
      ],
    };
    const plannedAttempt = {
      ...attempt,
      data: { ...attempt.data, review },
    };
    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents([plannedAttempt]),
      progress: deriveCourseProgress(course, [plannedAttempt]),
    });

    expect(markdown).toContain(
      "延伸计划：把消息积压场景迁移到日志系统，比较两者的处理方式。",
    );
    expect(markdown).toContain(
      "补强计划：先对比同步调用和异步解耦，再补齐旧办法的具体代价。",
    );
  });

  it("includes an AI reference answer after self-check attempts that have one", () => {
    const course = makeCourse(COURSE_ID);
    const attempt = makeCheckAttemptEvent("problem", "check-reference-0001");
    if (attempt.type !== "check.attempt") {
      throw new Error("unexpected event type");
    }
    const referenceAnswer = "参考作答正文第一行。\n\n第二段说明适用边界。";
    const withReference = {
      ...attempt,
      data: {
        ...attempt.data,
        review: { ...attempt.data.review, referenceAnswer },
      },
    };
    const legacyMarkdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents([attempt]),
      progress: deriveCourseProgress(course, [attempt]),
    });
    expect(legacyMarkdown).not.toContain("参考作答（AI 根据评分标准生成");

    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents([withReference]),
      progress: deriveCourseProgress(course, [withReference]),
    });
    expect(markdown).toContain(
      "参考作答（AI 根据评分标准生成，不是唯一正确答案，也不是客观验证）",
    );
    expect(markdown).toContain("参考作答正文第一行。");
    expect(markdown).toContain("第二段说明适用边界。");
    expect(markdown).not.toContain("referencePoints");
  });

  it("includes only the latest glossary as a four-column table", () => {
    const course = makeCourse(COURSE_ID);
    const first = makeGlossaryEvent("event-glossary-export-0001");
    const base = makeGlossaryEvent("event-glossary-export-0002");
    if (base.type !== "glossary") {
      throw new Error("unexpected event type");
    }
    const latest = {
      ...base,
      data: {
        terms: [
          {
            term: "A|B",
            definition: "第一行\n第二行",
            role: "测试作用",
            problem: "测试问题",
          },
        ],
      },
    };
    const events = [first, latest];

    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress: deriveCourseProgress(course, events),
    });

    expect(markdown).toContain("## 关键词表");
    expect(markdown).toContain(
      "| 核心术语 | 概念释义 | 主要作用 | 解决的问题 |",
    );
    expect(markdown).toContain("| A\\|B | 第一行 第二行 | 测试作用 | 测试问题 |");
    expect(markdown).not.toContain("std::mutex");
    expect(markdown.match(/^### 单元 /gm)).toHaveLength(5);
  });

  it("includes focused micro-lessons with their source attempt and plan", () => {
    const course = makeCourse(COURSE_ID);
    const attemptId = "event-export-attempt-0001";
    const events = [
      makeCheckAttemptEvent("problem", "check-export-0001", attemptId),
      makeFocusLessonEvent(
        "problem",
        attemptId,
        0,
        "event-export-focus-0001",
      ),
    ];
    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress: deriveCourseProgress(course, events),
    });

    expect(markdown).toContain("#### 针对性微课");
    expect(markdown).toContain("##### 延伸学习（第 1 次尝试）");
    expect(markdown).toContain("**针对标准：** 说清问题背景");
    expect(markdown).toContain(
      "**学习计划：** 把这条结论迁移到另一个排队场景，并说明适用边界。",
    );
    expect(markdown).toContain("这是导出的针对性微课。");
  });

  it("labels focused micro-lessons that come from task submissions", () => {
    const course = makeCourse(COURSE_ID);
    const definition = makeTaskDefinitionEvent(
      "problem",
      "task-focus-export-0001",
      "event-task-definition-focus-export-0001",
    );
    if (definition.type !== "task.definition") {
      throw new Error("unexpected event type");
    }
    const attempt = makeTaskAttemptEvent(
      "problem",
      definition.data.taskId,
      "event-task-attempt-focus-export-0001",
    );
    const focus = makeFocusLessonEvent(
      "problem",
      attempt.id,
      1,
      "event-export-focus-task-0001",
    );
    const events = [definition, attempt, focus];
    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress: deriveCourseProgress(course, events),
    });

    expect(markdown).toContain("#### 针对性微课");
    expect(markdown).toContain(
      "##### 延伸学习（来源：设计文档任务第 1 次提交）",
    );
    expect(markdown).not.toContain("referencePoints");
    for (const point of definition.data.referencePoints) {
      expect(markdown).not.toContain(point);
    }
  });

  it("shows skip records only when skipping is the unit's effective check state", () => {
    const course = makeCourse(COURSE_ID);
    const definition = makeCheckDefinitionEvent(
      "problem",
      "check-skip-state-0001",
    );
    if (definition.type !== "check.definition") {
      throw new Error("unexpected event type");
    }
    const attempt = makeCheckAttemptEvent("problem", definition.data.checkId);
    const skipped = makeCheckSkipEvent("problem");
    const render = (events: LearningEvent[]) =>
      renderCourseMarkdown({
        course,
        activities: toClientLearningEvents(events),
        progress: deriveCourseProgress(course, events),
      });

    const skipOnly = render([skipped]);
    expect(skipOnly).toContain("- 自检：已跳过");
    expect(skipOnly.match(/\*\*记录：\*\* 已跳过自检。/g)).toHaveLength(1);

    const skipThenDefinition = render([skipped, definition]);
    expect(skipThenDefinition).toContain("- 自检：已生成，待作答");
    expect(skipThenDefinition).not.toContain("已跳过自检");
    expect(skipThenDefinition).toContain("Kafka 解决的是什么问题？");

    const definitionThenSkip = render([definition, skipped]);
    expect(definitionThenSkip).toContain("- 自检：已跳过");
    expect(definitionThenSkip).toContain("**记录：** 已跳过自检。");

    const skipThenAttempt = render([skipped, definition, attempt]);
    expect(skipThenAttempt).toContain("- 自检：已尝试（1 次）");
    expect(skipThenAttempt).not.toContain("已跳过自检");
    expect(skipThenAttempt).toContain("第 1 次尝试");

    const attemptThenSkip = render([definition, attempt, skipped]);
    expect(attemptThenSkip).toContain("- 自检：已尝试（1 次）");
    expect(attemptThenSkip).not.toContain("已跳过自检");

    const repeatedSkips = render([
      skipped,
      makeCheckSkipEvent("problem"),
    ]);
    expect(repeatedSkips.match(/\*\*记录：\*\* 已跳过自检。/g)).toHaveLength(1);
  });

  it("preserves multi-line check questions as a blockquote", () => {
    const course = makeCourse(COURSE_ID);
    const definition = makeCheckDefinitionEvent(
      "problem",
      "check-question-format-0001",
    );
    if (definition.type !== "check.definition") {
      throw new Error("unexpected event type");
    }
    const events = [
      {
        ...definition,
        data: {
          ...definition.data,
          question: "第一行\n\n1. 现象甲\n2. 现象乙",
        },
      },
    ];
    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress: deriveCourseProgress(course, events),
    });

    expect(markdown).toContain(
      "**自检问题：**\n\n> 第一行\n>\n> 1. 现象甲\n> 2. 现象乙",
    );
    expect(markdown).not.toContain("第一行 1. 现象甲");
    expect(markdown).toContain("1. 说清问题背景");
  });

  it("demotes headings embedded in explanations, answers, questions, and focus lessons", () => {
    const course = makeCourse(COURSE_ID);
    const explanation = makeExplanationEvent(
      "problem",
      "event-heading-explanation-0001",
      "2026-12-15T00:00:00.000Z",
      [
        "# 一级标题",
        "",
        "## 二级标题",
        "",
        "### 三级标题",
        "",
        "Setext 标题",
        "===",
        "",
        "> # 引用里的标题",
        "",
        "```text",
        "# 代码里的标题",
        "```",
      ].join("\n"),
    );
    const chat = makeChatEvent("problem", "event-heading-chat-0001");
    if (chat.type !== "chat") {
      throw new Error("unexpected event type");
    }
    const chatWithHeading = {
      ...chat,
      data: { ...chat.data, assistant: { content: "## 回答标题\n\n正文" } },
    };
    const definition = makeCheckDefinitionEvent(
      "problem",
      "check-heading-0001",
      "event-heading-definition-0001",
    );
    if (definition.type !== "check.definition") {
      throw new Error("unexpected event type");
    }
    const definitionWithHeading = {
      ...definition,
      data: { ...definition.data, question: "# 题目标题\n\n题目正文" },
    };
    const attempt = makeCheckAttemptEvent(
      "problem",
      definition.data.checkId,
      "event-heading-attempt-0001",
    );
    const focus = makeFocusLessonEvent(
      "problem",
      attempt.id,
      0,
      "event-heading-focus-0001",
    );
    const events = [
      explanation,
      chatWithHeading,
      definitionWithHeading,
      attempt,
      focus,
    ];
    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress: deriveCourseProgress(course, events),
    });

    expect(markdown.startsWith("# Kafka 入门\n")).toBe(true);
    expect(markdown).toContain("##### 一级标题");
    expect(markdown).toContain("###### 二级标题");
    expect(markdown).toContain("###### 三级标题");
    expect(markdown).not.toContain("\n# 一级标题");
    expect(markdown).not.toContain("\n## 二级标题");
    expect(markdown).not.toContain("\n### 三级标题");
    expect(markdown).toContain("##### Setext 标题");
    expect(markdown).not.toContain("Setext 标题\n===");
    expect(markdown).toContain("> ##### 引用里的标题");
    expect(markdown).toContain("```text\n# 代码里的标题\n```");
    expect(markdown).toContain("##### 回答标题");
    expect(markdown).toContain("> ##### 题目标题");
    expect(markdown).toContain("###### 学习目标");
  });

  it("exports design document tasks and attempts without hidden reference points", () => {
    const course = makeCourse(COURSE_ID);
    const definition = makeTaskDefinitionEvent(
      "problem",
      "task-export-0001",
      "event-task-definition-0001",
    );
    if (definition.type !== "task.definition") {
      throw new Error("unexpected event type");
    }
    const firstAttempt = makeTaskAttemptEvent(
      "problem",
      definition.data.taskId,
      "event-task-attempt-0001",
    );
    const secondAttempt = makeTaskAttemptEvent(
      "problem",
      definition.data.taskId,
      "event-task-attempt-0002",
    );
    if (secondAttempt.type !== "task.attempt") {
      throw new Error("unexpected event type");
    }
    const events = [
      definition,
      firstAttempt,
      {
        ...secondAttempt,
        data: {
          ...secondAttempt.data,
          submission: {
            type: "document",
            content: "第二版设计文档\n\n补充了取舍理由。",
          },
        },
      },
    ];

    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress: deriveCourseProgress(course, events),
    });

    expect(markdown).toContain("#### 设计文档任务");
    expect(markdown).toContain("- 任务：已提交（2 次）");
    expect(markdown).toContain(`**任务：** ${definition.data.title}`);
    expect(markdown).toContain(`**目标：** ${definition.data.goal}`);
    expect(markdown).toContain(`**交付物：** ${definition.data.deliverable}`);
    expect(markdown).toContain("**约束：**");
    expect(markdown).toContain("**可用资料/提示：**");
    expect(markdown).toContain(`1. ${definition.data.criteria[0]}`);
    expect(markdown).toContain("##### 第 1 次提交");
    expect(markdown).toContain("##### 第 2 次提交");
    expect(markdown).toContain("第二版设计文档");
    expect(markdown).toContain("AI 评审反馈（按评分标准，不是客观验证）");
    expect(markdown).toContain("延伸计划：");
    expect(markdown).toContain("修改计划：");
    expect(markdown.match(/^# /gm)).toHaveLength(1);
    expect(markdown).not.toContain("referencePoints");
    for (const point of definition.data.referencePoints) {
      expect(markdown).not.toContain(point);
    }
  });

  it("shows a task skip only when skipping is the final task state", () => {
    const course = makeCourse(COURSE_ID);
    const definition = makeTaskDefinitionEvent("problem", "task-skip-0001");
    if (definition.type !== "task.definition") {
      throw new Error("unexpected event type");
    }
    const skip = makeTaskSkipEvent("problem", definition.data.taskId);
    const attempt = makeTaskAttemptEvent("problem", definition.data.taskId);

    const skipped = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents([definition, skip]),
      progress: deriveCourseProgress(course, [definition, skip]),
    });
    expect(skipped).toContain("**记录：** 已跳过设计文档任务。");
    expect(skipped).toContain("- 任务：已跳过");

    const attempted = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents([definition, skip, attempt]),
      progress: deriveCourseProgress(course, [definition, skip, attempt]),
    });
    expect(attempted).not.toContain("已跳过设计文档任务。");
    expect(attempted).toContain("##### 第 1 次提交");
    expect(attempted).toContain("- 任务：已提交（1 次）");
  });

  it("keeps the task section visible when only a skip exists", () => {
    const course = makeCourse(COURSE_ID);
    const skip = makeTaskSkipEvent("problem");
    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents([skip]),
      progress: deriveCourseProgress(course, [skip]),
    });

    expect(markdown).toContain("#### 设计文档任务");
    expect(markdown).toContain("_尚未开始设计文档任务。_");
    expect(markdown).toContain("**记录：** 已跳过设计文档任务。");
  });

  it("exports example learning content under the task unit without hidden reference points", () => {
    const course = makeCourse(COURSE_ID);
    const definition = makeTaskDefinitionEvent(
      "problem",
      "task-example-export-0001",
      "event-task-definition-export-0001",
    );
    if (definition.type !== "task.definition") {
      throw new Error("unexpected event type");
    }
    const attempt = makeTaskAttemptEvent(
      "problem",
      definition.data.taskId,
      "event-task-attempt-export-0001",
    );
    const example = makeExampleEvent(
      "problem",
      definition.data.taskId,
      "## 完整示例\n\n### 方案示例\n\n示例正文。\n\n## 推理过程\n\n推理说明。",
      "event-example-export-0001",
    );
    const events = [definition, attempt, example];

    const markdown = renderCourseMarkdown({
      course,
      activities: toClientLearningEvents(events),
      progress: deriveCourseProgress(course, events),
    });

    expect(markdown).toContain("#### 示例");
    expect(markdown).toContain("###### 完整示例");
    expect(markdown).toContain("###### 方案示例");
    expect(markdown).toContain("###### 推理过程");
    expect(markdown).toContain("示例正文。");
    expect(markdown).toContain("不是客观验证");
    expect(markdown).not.toContain("referencePoints");
    for (const point of definition.data.referencePoints) {
      expect(markdown).not.toContain(point);
    }
  });
});
