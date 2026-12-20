import { randomUUID } from "node:crypto";
import {
  UNIT_KINDS,
  type Course,
  type LearningEvent,
  type UnitKind,
} from "../../src/shared/index.js";

const NOW = "2026-12-15T00:00:00.000Z";
const META = { model: "test-model", promptId: "test", promptVersion: "1" };

const sections = UNIT_KINDS.map((kind) => ({
  kind,
  title: `${kind} title`,
  focus: `${kind} focus`,
}));

export function makeCourse(id = randomUUID(), overrides: Partial<Course> = {}): Course {
  return {
    schemaVersion: 1,
    id,
    technology: "Kafka",
    profile: { level: "beginner", goal: "能判断项目里何时该用" },
    outline: {
      title: "Kafka 入门",
      oneLine: "用于理解分布式事件流的入门课。",
      recognizedAs: "Apache Kafka（分布式事件流平台）",
      scope: "点对点消息与事件流的基本概念。",
      assumptions: ["学习者了解消息队列的基本概念。"],
      confidence: "high",
      sections,
    },
    outlineMeta: { model: "test-model", promptId: "outline", promptVersion: "1" },
    progress: { currentUnitId: "problem", completedUnits: [] },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeExplanationEvent(
  unitId: UnitKind,
  id = randomUUID(),
  at = NOW,
  content = "一段讲解",
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "explanation",
    data: { content },
    meta: META,
  };
}

export function makeCheckDefinitionEvent(
  unitId: UnitKind,
  checkId = randomUUID(),
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "check.definition",
    data: {
      checkId,
      question: "Kafka 解决的是什么问题？",
      criteria: ["说清问题背景", "说清旧办法为何不够"],
      referencePoints: ["异步解耦", "削峰", "日志型持久化"],
    },
    meta: META,
  };
}

export function makeCheckAttemptEvent(
  unitId: UnitKind,
  checkId: string,
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "check.attempt",
    data: {
      checkId,
      submission: { type: "text", content: "我的答案" },
      review: {
        overall: "partial",
        criteria: [
          {
            criterion: "说清问题背景",
            result: "met",
            evidence: "答案提到消息积压。",
            comment: "背景说清了。",
          },
        ],
        feedback: "还需要补充旧方案的对比。",
        nextStep: "补充一个不用 Kafka 时的具体方案。",
      },
    },
    meta: META,
  };
}

export function makeCheckSkipEvent(
  unitId: UnitKind,
  checkId: string | null = null,
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "check.skip",
    data: { checkId },
  };
}

export const TASK_CRITERIA = [
  "说明方案目标与边界",
  "说明关键取舍及理由",
] as const;

export function makeTaskDefinitionEvent(
  unitId: UnitKind,
  taskId = randomUUID(),
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "task.definition",
    data: {
      taskId,
      title: "设计一个可落地的方案",
      goal: "根据本单元内容，为给定场景设计一个取舍清晰的方案。",
      deliverable: "一份包含目标、方案、取舍和验证方式的短设计文档。",
      constraints: ["不要运行代码", "说明至少一个替代方案"],
      hints: ["先列出约束，再比较方案"],
      criteria: [...TASK_CRITERIA],
      referencePoints: [
        "方案应明确服务对象与不做的范围",
        "应比较至少两个替代方案的代价",
      ],
    },
    meta: META,
  };
}

export function makeTaskAttemptEvent(
  unitId: UnitKind,
  taskId: string,
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "task.attempt",
    data: {
      taskId,
      submission: {
        type: "document",
        content: "我的设计文档第一版。",
      },
      review: {
        overall: "partial",
        criteria: [
          {
            criterion: TASK_CRITERIA[0],
            result: "met",
            evidence: "文档说明了目标与边界。",
            comment: "目标和边界清楚。",
            learningPlan: "把同一目标迁移到另一个场景，检查边界是否仍成立。",
          },
          {
            criterion: TASK_CRITERIA[1],
            result: "partial",
            evidence: "文档提到了一个替代方案，但理由不充分。",
            comment: "需要更清楚地说明取舍依据。",
            learningPlan: "补充替代方案的代价比较，并说明为什么选择当前方案。",
          },
        ],
        feedback: "方案基本成形，但取舍理由还需要补充。",
        nextStep: "补充替代方案的比较和取舍依据后重提。",
      },
    },
    meta: META,
  };
}

export function makeTaskSkipEvent(
  unitId: UnitKind,
  taskId: string | null = null,
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "task.skip",
    data: { taskId },
  };
}

export function makeExampleEvent(
  unitId: UnitKind,
  taskId: string,
  content = "## 完整示例\n\n示例正文。\n\n## 推理过程\n\n推理说明。",
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "example",
    data: { taskId, content },
    meta: { model: "test-model", promptId: "example", promptVersion: "1" },
  };
}

export function makeChatEvent(
  unitId: UnitKind,
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "chat",
    data: {
      user: { content: "为什么需要分区？" },
      assistant: { content: "分区用于并行和扩展。" },
    },
    meta: { model: "test-model", promptId: "chat", promptVersion: "1" },
  };
}

export function makeGlossaryEvent(
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    type: "glossary",
    data: {
      terms: [
        {
          term: "std::mutex",
          definition: "互斥量，用来保护临界区。",
          role: "让同一时刻只有一个线程进入被保护的代码。",
          problem: "避免多个线程无同步地修改同一份共享数据。",
        },
        {
          term: "RAII",
          definition: "资源获取即初始化，用对象生命周期管理资源。",
          role: "让锁等资源在离开作用域时自动释放。",
          problem: "避免异常路径或提前返回时忘记释放资源。",
        },
      ],
    },
    meta: {
      model: "test-model",
      promptId: "glossary",
      promptVersion: "1",
    },
  };
}

export function makeFocusLessonEvent(
  unitId: UnitKind,
  attemptId: string,
  criterionIndex = 0,
  id = randomUUID(),
  at = NOW,
): LearningEvent {
  return {
    id,
    at,
    unitId,
    type: "focus.lesson",
    data: {
      attemptId,
      criterionIndex,
      mode: "extend",
      criterion: "说清问题背景",
      learningPlan: "把这条结论迁移到另一个排队场景，并说明适用边界。",
      content: "## 学习目标\n\n这是导出的针对性微课。",
    },
    meta: {
      model: "test-model",
      promptId: "focus.lesson",
      promptVersion: "1",
    },
  };
}
