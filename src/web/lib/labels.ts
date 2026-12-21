import {
  UNIT_KINDS,
  type CheckStatus,
  type Course,
  type FocusLessonMode,
  type JobProblemPriority,
  type LearnerLevel,
  type ReviewCriterion,
  type ReviewResult,
  type TaskStatus,
  type UnitKind,
} from "../../shared/index.js";

export const LEARNER_LEVEL_OPTIONS: ReadonlyArray<{
  readonly value: LearnerLevel;
  readonly label: string;
}> = [
  { value: "beginner", label: "完全不了解" },
  { value: "basics", label: "知道一点" },
  { value: "practiced", label: "用过但不深" },
  { value: "advanced", label: "想深入原理" },
];

export const LEARNER_LEVEL_LABELS: Record<LearnerLevel, string> = {
  beginner: "完全不了解",
  basics: "知道一点",
  practiced: "用过但不深",
  advanced: "想深入原理",
};

export const UNIT_KIND_LABELS: Record<UnitKind, string> = {
  problem: "问题",
  model: "模型",
  mechanism: "机制",
  implementation: "实现",
  boundary: "边界",
};

export const CONFIDENCE_LABELS: Record<Course["outline"]["confidence"], string> = {
  high: "高",
  medium: "中",
  low: "低",
};

export const FOCUS_MODE_LABELS: Record<FocusLessonMode, string> = {
  reinforce: "补强学习",
  extend: "延伸学习",
};

export const JOB_PRIORITY_LABELS: Record<JobProblemPriority, string> = {
  high: "高优先级",
  medium: "中优先级",
  low: "低优先级",
};

export const CHECK_STATUS_LABELS: Record<CheckStatus, string> = {
  not_started: "未开始",
  defined: "待回答",
  attempted: "已尝试",
  skipped: "已跳过",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  not_started: "未开始",
  defined: "待提交",
  attempted: "已提交",
  skipped: "已跳过",
};

export function taskStatusText(
  status: TaskStatus,
  attemptCount: number,
): string {
  return status === "attempted"
    ? `${TASK_STATUS_LABELS.attempted}（${attemptCount} 次）`
    : TASK_STATUS_LABELS[status];
}

export const REVIEW_OVERALL_LABELS: Record<
  ReviewResult["overall"],
  string
> = {
  correct: "达到标准",
  partial: "部分达到",
  incorrect: "未达到",
};

export const REVIEW_CRITERION_LABELS: Record<
  ReviewCriterion["result"],
  string
> = {
  met: "满足",
  partial: "部分满足",
  missing: "未满足",
};

export function isUnitKind(value: string | null): value is UnitKind {
  return value !== null && (UNIT_KINDS as readonly string[]).includes(value);
}

export function sectionTitle(course: Course, kind: UnitKind): string {
  return (
    course.outline.sections.find((section) => section.kind === kind)?.title ??
    kind
  );
}

export function completedUnitTitles(course: Course): string[] {
  return course.progress.completedUnits.map((kind) => sectionTitle(course, kind));
}

export function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatAttemptTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
