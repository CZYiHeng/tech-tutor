import type { PromptVersionRef } from "./prompt-registry.js";
import { CHECK_REVIEW_PROMPT, TASK_REVIEW_PROMPT } from "./rubric-reviewer.js";
import {
  CHAT_PROMPT,
  CHECK_DEFINE_PROMPT,
  EXAMPLE_PROMPT,
  EXPLAIN_PROMPT,
  FOCUS_LESSON_PROMPT,
  GLOSSARY_PROMPT,
  OUTLINE_PROMPT,
  TASK_FOCUS_LESSON_PROMPT,
  TASK_DEFINE_PROMPT,
  JOB_ANALYZE_PROMPT,
} from "./tutor-ai.js";

export interface PromptCatalogEntry {
  readonly ref: PromptVersionRef;
  readonly title: string;
  readonly description: string;
}

/**
 * 界面可管理的当前生效提示词。历史版本（例如 check.review@1）保留在清单中，
 * 但不在此处列出，也不允许通过界面覆盖。
 */
export const ACTIVE_PROMPT_CATALOG: readonly PromptCatalogEntry[] = [
  {
    ref: OUTLINE_PROMPT,
    title: "课程大纲",
    description: "根据学习请求生成五个固定单元的大纲。",
  },
  {
    ref: EXPLAIN_PROMPT,
    title: "单元讲解",
    description: "为当前学习单元写讲解内容。",
  },
  {
    ref: CHAT_PROMPT,
    title: "自由追问",
    description: "回答学习者在当前单元内的追问。",
  },
  {
    ref: CHECK_DEFINE_PROMPT,
    title: "自检题",
    description: "为当前单元生成自检题、评分标准和参考要点。",
  },
  {
    ref: CHECK_REVIEW_PROMPT,
    title: "自检评审",
    description: "按评分标准评审自检答案，给出逐条反馈、学习计划和参考作答。",
  },
  {
    ref: TASK_DEFINE_PROMPT,
    title: "设计文档任务",
    description: "为当前单元生成设计文档任务。",
  },
  {
    ref: TASK_REVIEW_PROMPT,
    title: "设计文档任务评审",
    description: "按评分标准评审设计文档，给出逐条反馈和修改计划。",
  },
  {
    ref: EXAMPLE_PROMPT,
    title: "示例学习",
    description: "围绕当前单元的设计文档任务生成对照示例。",
  },
  {
    ref: FOCUS_LESSON_PROMPT,
    title: "针对性微课",
    description: "根据自检反馈和学习计划生成针对性微课。",
  },
  {
    ref: TASK_FOCUS_LESSON_PROMPT,
    title: "任务针对性微课",
    description: "根据设计文档任务的评审反馈和学习计划生成针对性微课。",
  },
  {
    ref: GLOSSARY_PROMPT,
    title: "关键词表",
    description: "根据课程大纲和单元讲解整理课程级关键词表。",
  },
  {
    ref: JOB_ANALYZE_PROMPT,
    title: "岗位描述分析",
    description: "从岗位描述中提炼目标岗位要解决的问题、证据和学习目标。",
  },
];
