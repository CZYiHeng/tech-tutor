import MarkdownIt from "markdown-it";
import {
  UNIT_KINDS,
  type CheckStatus,
  type ClientLearningEvent,
  type Course,
  type CourseProgressView,
  type FocusLessonMode,
  type LearnerLevel,
  type ReviewCriterion,
  type ReviewResult,
  type TaskSpec,
  type TaskStatus,
  type UnitKind,
} from "../shared/index.js";
import type { StoreWarning } from "./store/contracts.js";

const LEVEL_LABELS: Record<LearnerLevel, string> = {
  beginner: "完全不了解",
  basics: "知道一点",
  practiced: "用过但不深",
  advanced: "想深入原理",
};

const KIND_LABELS: Record<UnitKind, string> = {
  problem: "问题",
  model: "模型",
  mechanism: "机制",
  implementation: "实现",
  boundary: "边界",
};

const CONFIDENCE_LABELS: Record<Course["outline"]["confidence"], string> = {
  high: "高",
  medium: "中",
  low: "低",
};

const OVERALL_LABELS: Record<ReviewResult["overall"], string> = {
  correct: "达到标准",
  partial: "部分达到",
  incorrect: "未达到",
};

const RESULT_LABELS: Record<ReviewCriterion["result"], string> = {
  met: "满足",
  partial: "部分满足",
  missing: "未满足",
};

const FOCUS_MODE_LABELS: Record<FocusLessonMode, string> = {
  reinforce: "补强学习",
  extend: "延伸学习",
};

type ExplanationEvent = Extract<ClientLearningEvent, { type: "explanation" }>;
type ChatEvent = Extract<ClientLearningEvent, { type: "chat" }>;
type CheckDefinitionEvent = Extract<
  ClientLearningEvent,
  { type: "check.definition" }
>;
type CheckAttemptEvent = Extract<ClientLearningEvent, { type: "check.attempt" }>;
type CheckSkipEvent = Extract<ClientLearningEvent, { type: "check.skip" }>;
type FocusLessonEvent = Extract<ClientLearningEvent, { type: "focus.lesson" }>;
type GlossaryEvent = Extract<ClientLearningEvent, { type: "glossary" }>;
type TaskDefinitionEvent = Extract<
  ClientLearningEvent,
  { type: "task.definition" }
>;
type TaskAttemptEvent = Extract<ClientLearningEvent, { type: "task.attempt" }>;
type TaskSkipEvent = Extract<ClientLearningEvent, { type: "task.skip" }>;
type ExampleEvent = Extract<ClientLearningEvent, { type: "example" }>;

function singleLine(text: string): string {
  return text.trim().replace(/\s*\r?\n+\s*/g, " ");
}

function tableCell(text: string): string {
  return singleLine(text).replace(/\|/g, "\\|");
}

function blockquote(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return ">";
  return trimmed
    .split(/\r?\n/)
    .map((line) => (line.length === 0 ? ">" : `> ${line}`))
    .join("\n");
}

const embeddedMarkdownParser = new MarkdownIt({ html: false });

interface HeadingRange {
  readonly level: number;
  readonly start: number;
  readonly end: number;
  readonly markup: string;
}

function stripBlockquotePrefix(line: string): string {
  return line.replace(/^(?:[ \t]*>[ \t]?)*[ \t]*/, "");
}

/**
 * 把嵌入导出的 Markdown 标题整体下移到 minimumLevel 之下，避免与导出文档的
 * 单元标题和导出文档标题冲突。只改写解析器识别出的标题行，因此代码块中的
 * `#` 不会被当作标题处理。
 */
function normalizeEmbeddedHeadings(
  source: string,
  minimumLevel: number,
): string {
  if (source.length === 0) return source;

  const headings: HeadingRange[] = [];
  for (const token of embeddedMarkdownParser.parse(source, {})) {
    if (token.type !== "heading_open" || token.map === null) continue;
    const level = Number(token.tag.slice(1));
    if (!Number.isInteger(level) || level < 1 || level > 6) continue;
    headings.push({
      level,
      start: token.map[0],
      end: token.map[1],
      markup: token.markup,
    });
  }
  if (headings.length === 0) return source;

  const highestLevel = Math.min(...headings.map((heading) => heading.level));
  const shift =
    highestLevel < minimumLevel ? minimumLevel - highestLevel : 0;
  if (shift === 0) return source;

  const lines = source.split(/\r?\n/);
  const output: string[] = [];
  let cursor = 0;

  for (const heading of headings) {
    if (heading.start < cursor) continue;
    output.push(...lines.slice(cursor, heading.start));
    const targetLevel = Math.min(6, heading.level + shift);
    const hashes = "#".repeat(targetLevel);

    if (heading.markup.startsWith("#")) {
      const line = lines[heading.start] ?? "";
      output.push(
        line.replace(
          /^(.*?)(#{1,6})(?=[ \t]|$)/,
          (_match, prefix: string) => `${prefix}${hashes}`,
        ),
      );
    } else {
      const prefix =
        /^((?:[ \t]*>[ \t]?)*[ \t]*)/.exec(lines[heading.start] ?? "")?.[1] ??
        "";
      const title = lines
        .slice(heading.start, Math.max(heading.start, heading.end - 1))
        .map((line) => stripBlockquotePrefix(line).trim())
        .filter((line) => line.length > 0)
        .join(" ");
      output.push(`${prefix}${hashes} ${title}`);
    }

    cursor = heading.end;
  }

  output.push(...lines.slice(cursor));
  return output.join("\n");
}

function checkStatusLabel(status: CheckStatus, attemptCount: number): string {
  switch (status) {
    case "not_started":
      return "未开始";
    case "defined":
      return "已生成，待作答";
    case "attempted":
      return `已尝试（${attemptCount} 次）`;
    case "skipped":
      return "已跳过";
  }
}

function taskStatusLabel(status: TaskStatus, attemptCount: number): string {
  switch (status) {
    case "not_started":
      return "未开始";
    case "defined":
      return "已生成，待提交";
    case "attempted":
      return `已提交（${attemptCount} 次）`;
    case "skipped":
      return "已跳过";
  }
}

interface ReviewAttemptLabels {
  readonly heading: string;
  readonly submissionLabel: string;
  readonly feedbackLabel: string;
  readonly metPlanLabel: string;
  readonly otherPlanLabel: string;
}

function renderReviewedAttempt(
  attemptNumber: number,
  submission: string,
  review: ReviewResult,
  labels: ReviewAttemptLabels,
): string {
  const criteriaLines = review.criteria.flatMap((item) => [
    `- 标准：${singleLine(item.criterion)}`,
    `  - 结果：${RESULT_LABELS[item.result]}`,
    `  - 依据：${singleLine(item.evidence)}`,
    `  - 说明：${singleLine(item.comment)}`,
    ...(item.learningPlan
      ? [
          `  - ${
            item.result === "met"
              ? labels.metPlanLabel
              : labels.otherPlanLabel
          }：${singleLine(item.learningPlan)}`,
        ]
      : []),
  ]);

  return [
    `##### 第 ${attemptNumber} ${labels.heading}`,
    "",
    `**${labels.submissionLabel}：**`,
    blockquote(submission),
    "",
    `**${labels.feedbackLabel}**`,
    "",
    `- 总体：${OVERALL_LABELS[review.overall]}`,
    ...criteriaLines,
    "",
    `**总体反馈：** ${singleLine(review.feedback)}`,
    "",
    `**下一步：** ${singleLine(review.nextStep)}`,
  ].join("\n");
}

const CHECK_ATTEMPT_LABELS: ReviewAttemptLabels = {
  heading: "次尝试",
  submissionLabel: "作答",
  feedbackLabel: "AI 反馈（按评分标准，不是客观验证）",
  metPlanLabel: "延伸计划",
  otherPlanLabel: "补强计划",
};

const TASK_ATTEMPT_LABELS: ReviewAttemptLabels = {
  heading: "次提交",
  submissionLabel: "提交",
  feedbackLabel: "AI 评审反馈（按评分标准，不是客观验证）",
  metPlanLabel: "延伸计划",
  otherPlanLabel: "修改计划",
};

function renderAttempt(
  attemptNumber: number,
  event: CheckAttemptEvent,
): string {
  const blocks = [
    renderReviewedAttempt(
      attemptNumber,
      event.data.submission.content,
      event.data.review,
      CHECK_ATTEMPT_LABELS,
    ),
  ];
  if (event.data.review.referenceAnswer) {
    blocks.push(
      [
        "**参考作答（AI 根据评分标准生成，不是唯一正确答案，也不是客观验证）：**",
        "",
        normalizeEmbeddedHeadings(event.data.review.referenceAnswer.trim(), 6),
      ].join("\n"),
    );
  }
  return blocks.join("\n\n");
}

function renderTaskDefinition(task: TaskSpec): string {
  return [
    `**任务：** ${singleLine(task.title)}`,
    `**目标：** ${singleLine(task.goal)}`,
    `**交付物：** ${singleLine(task.deliverable)}`,
    "",
    "**约束：**",
    ...task.constraints.map((constraint) => `- ${singleLine(constraint)}`),
    ...(task.hints.length > 0
      ? [
          "",
          "**可用资料/提示：**",
          ...task.hints.map((hint) => `- ${singleLine(hint)}`),
        ]
      : []),
    "",
    "**评分标准：**",
    ...task.criteria.map(
      (criterion, criterionIndex) =>
        `${criterionIndex + 1}. ${singleLine(criterion)}`,
    ),
  ].join("\n");
}

export interface CourseExportInput {
  readonly course: Course;
  readonly activities: readonly ClientLearningEvent[];
  readonly progress: CourseProgressView;
  readonly warnings?: readonly StoreWarning[];
}

/**
 * 从课程和客户端可见事件生成自包含的 Markdown 导出。
 * 不输出自检参考要点字段；作答后随评审保存的 AI 参考作答可能包含相同知识点。
 */
export function renderCourseMarkdown({
  course,
  activities,
  progress,
  warnings = [],
}: CourseExportInput): string {
  const sections = new Map(
    course.outline.sections.map((section) => [section.kind, section]),
  );
  const titleOf = (kind: UnitKind): string =>
    singleLine(sections.get(kind)?.title ?? kind);
  const completed = new Set(course.progress.completedUnits);
  const completedTitles = UNIT_KINDS.filter((kind) => completed.has(kind)).map(
    titleOf,
  );
  const currentTitle = titleOf(course.progress.currentUnitId);

  const parts: string[] = [];
  parts.push(`# ${singleLine(course.outline.title)}`);
  parts.push(`> ${singleLine(course.outline.oneLine)}`);
  parts.push(
    [
      `- 技术：${singleLine(course.technology)}`,
      `- 学习者基础：${LEVEL_LABELS[course.profile.level]}`,
      `- 学习目标：${course.profile.goal.trim() || "未指定"}`,
      `- 当前单元：${currentTitle}（${KIND_LABELS[course.progress.currentUnitId]}）`,
      `- 已完成单元：${completedTitles.length > 0 ? completedTitles.join("、") : "暂无"}`,
    ].join("\n"),
  );
  parts.push(
    "> 说明：本文件由 TechTutor 导出。讲解、自检反馈、任务评审反馈和示例由 AI 生成，可能出错；自检反馈和任务评审是按评分标准给出的意见，不是客观验证。",
  );
  if (warnings.length > 0) {
    parts.push(
      `> 注意：导出时发现 ${warnings.length} 条损坏的事件记录，相关内容可能未包含。`,
    );
  }

  const assumptions = course.outline.assumptions;
  parts.push(
    [
      "## 课程范围",
      "",
      course.outline.scope.trim(),
      "",
      `- 识别为：${singleLine(course.outline.recognizedAs)}`,
      `- 可信度（模型自评）：${CONFIDENCE_LABELS[course.outline.confidence]}`,
      "- 前提假设：",
      ...(assumptions.length > 0
        ? assumptions.map((assumption) => `  - ${singleLine(assumption)}`)
        : ["  - 无"]),
    ].join("\n"),
  );

  parts.push(
    [
      "## 课程大纲",
      "",
      ...UNIT_KINDS.map((kind, index) => {
        const section = sections.get(kind);
        return `${index + 1}. **${titleOf(kind)}**（${KIND_LABELS[kind]}） — ${singleLine(section?.focus ?? "")}`;
      }),
    ].join("\n"),
  );

  const latestGlossary = activities
    .filter((event): event is GlossaryEvent => event.type === "glossary")
    .at(-1);
  if (latestGlossary) {
    parts.push(
      [
        "## 关键词表",
        "",
        "> 关键词表由 AI 整理，可能出错；用于统一理解课程中的术语。",
        "",
        "| 核心术语 | 概念释义 | 主要作用 | 解决的问题 |",
        "| --- | --- | --- | --- |",
        ...latestGlossary.data.terms.map(
          (term) =>
            `| ${tableCell(term.term)} | ${tableCell(term.definition)} | ${tableCell(term.role)} | ${tableCell(term.problem)} |`,
        ),
      ].join("\n"),
    );
  }

  parts.push("## 学习记录");

  UNIT_KINDS.forEach((kind, index) => {
    const section = sections.get(kind);
    const unitProgress = progress.units.find((unit) => unit.unitId === kind);
    const unitEvents = activities.filter(
      (event): event is Extract<ClientLearningEvent, { unitId: UnitKind }> =>
        "unitId" in event && event.unitId === kind,
    );
    const blocks: string[] = [];

    blocks.push(`### 单元 ${index + 1}：${titleOf(kind)}`);
    blocks.push(
      [
        `- 类型：${KIND_LABELS[kind]}（${kind}）`,
        `- 重点：${singleLine(section?.focus ?? "")}`,
        `- 完成：${unitProgress?.completed ? "已完成" : "未完成"}`,
        `- 讲解：${unitProgress?.explanationAvailable ? "已有" : "未生成"}`,
        `- 自检：${
          unitProgress
            ? checkStatusLabel(unitProgress.checkStatus, unitProgress.attemptCount)
            : "未知"
        }`,
        `- 任务：${
          unitProgress
            ? taskStatusLabel(
                unitProgress.taskStatus,
                unitProgress.taskAttemptCount,
              )
            : "未知"
        }`,
      ].join("\n"),
    );

    const explanations = unitEvents.filter(
      (event): event is ExplanationEvent => event.type === "explanation",
    );
    const explanation = explanations.at(-1);
    blocks.push("#### 讲解");
    blocks.push(
      explanation
        ? normalizeEmbeddedHeadings(explanation.data.content.trim(), 5)
        : "_尚未生成讲解。_",
    );

    const chats = unitEvents.filter(
      (event): event is ChatEvent => event.type === "chat",
    );
    blocks.push("#### 问答");
    if (chats.length === 0) {
      blocks.push("_暂无问答。_");
    } else {
      blocks.push(
        chats
          .map((event) =>
            [
              "**问：**",
              blockquote(event.data.user.content),
              "",
              "**答：**",
              normalizeEmbeddedHeadings(
                event.data.assistant.content.trim(),
                5,
              ),
            ].join("\n"),
          )
          .join("\n\n---\n\n"),
      );
    }

    const definitions = unitEvents.filter(
      (event): event is CheckDefinitionEvent =>
        event.type === "check.definition",
    );
    const definition = definitions.at(-1);
    blocks.push("#### 自检");
    if (definition) {
      blocks.push(
        [
          "**自检问题：**",
          "",
          blockquote(
            normalizeEmbeddedHeadings(definition.data.question.trim(), 5),
          ),
          "",
          "**评分标准：**",
          ...definition.data.criteria.map(
            (criterion, criterionIndex) =>
              `${criterionIndex + 1}. ${singleLine(criterion)}`,
          ),
        ].join("\n"),
      );
    } else {
      blocks.push("_尚未生成自检。_");
    }

    const checkRecords = unitEvents.filter(
      (event): event is CheckAttemptEvent | CheckSkipEvent =>
        event.type === "check.attempt" || event.type === "check.skip",
    );
    let attemptNumber = 0;
    const attemptNumbers = new Map<string, number>();
    const finalCheckStatus = unitProgress?.checkStatus;
    let skipRendered = false;
    for (const record of checkRecords) {
      if (record.type === "check.skip") {
        // 与 deriveCourseProgress 和页面展示一致：只有最终状态仍是“已跳过”
        // 时才显示跳过记录；被后续定义或作答覆盖的跳过记录不再输出。
        // 缺少单元进度时保留逐条输出，避免调用方传入不完整数据时静默丢失信息。
        const showSkip =
          finalCheckStatus === undefined ||
          (finalCheckStatus === "skipped" && !skipRendered);
        if (showSkip) {
          skipRendered = true;
          blocks.push("**记录：** 已跳过自检。");
        }
      } else {
        attemptNumber += 1;
        attemptNumbers.set(record.id, attemptNumber);
        blocks.push(renderAttempt(attemptNumber, record));
      }
    }

    const focusLessons = unitEvents.filter(
      (event): event is FocusLessonEvent => event.type === "focus.lesson",
    );
    const taskDefinitions = unitEvents.filter(
      (event): event is TaskDefinitionEvent =>
        event.type === "task.definition",
    );
    const taskDefinition = taskDefinitions.at(-1);
    const taskAttempts = unitEvents.filter(
      (event): event is TaskAttemptEvent => event.type === "task.attempt",
    );
    const taskSkips = unitEvents.filter(
      (event): event is TaskSkipEvent => event.type === "task.skip",
    );
    blocks.push("#### 设计文档任务");
    if (taskDefinition) {
      blocks.push(renderTaskDefinition(taskDefinition.data));
    } else {
      blocks.push("_尚未开始设计文档任务。_");
    }
    let taskAttemptNumber = 0;
    const taskAttemptNumbers = new Map<string, number>();
    for (const attempt of taskAttempts) {
      taskAttemptNumber += 1;
      taskAttemptNumbers.set(attempt.id, taskAttemptNumber);
      blocks.push(
        renderReviewedAttempt(
          taskAttemptNumber,
          attempt.data.submission.content,
          attempt.data.review,
          TASK_ATTEMPT_LABELS,
        ),
      );
    }
    const finalTaskStatus = unitProgress?.taskStatus;
    const showTaskSkip =
      taskSkips.length > 0 &&
      (finalTaskStatus === undefined || finalTaskStatus === "skipped");
    if (showTaskSkip) {
      blocks.push("**记录：** 已跳过设计文档任务。");
    }

    const examples = unitEvents.filter(
      (event): event is ExampleEvent => event.type === "example",
    );
    if (examples.length > 0) {
      blocks.push("#### 示例");
      blocks.push(
        "> 示例由 AI 根据本单元设计文档任务生成，供对照学习，不是客观验证。",
      );
      for (const example of examples) {
        blocks.push(
          normalizeEmbeddedHeadings(example.data.content.trim(), 6),
        );
      }
    }

    if (focusLessons.length > 0) {
      blocks.push("#### 针对性微课");
      for (const lesson of focusLessons) {
        const sourceAttempt = attemptNumbers.get(lesson.data.attemptId);
        const sourceTaskAttempt = taskAttemptNumbers.get(
          lesson.data.attemptId,
        );
        const sourceLabel =
          sourceAttempt !== undefined
            ? `（第 ${sourceAttempt} 次尝试）`
            : sourceTaskAttempt !== undefined
              ? `（来源：设计文档任务第 ${sourceTaskAttempt} 次提交）`
              : "";
        blocks.push(
          [
            `##### ${FOCUS_MODE_LABELS[lesson.data.mode]}${sourceLabel}`,
            "",
            `**针对标准：** ${singleLine(lesson.data.criterion)}`,
            "",
            `**学习计划：** ${singleLine(lesson.data.learningPlan)}`,
            "",
            normalizeEmbeddedHeadings(lesson.data.content.trim(), 6),
          ].join("\n"),
        );
      }
    }

    parts.push(blocks.join("\n\n"));
  });

  return `${parts.join("\n\n")}\n`;
}
