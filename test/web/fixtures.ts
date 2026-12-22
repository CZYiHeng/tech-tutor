import {
  UNIT_KINDS,
  type ClientLearningEvent,
  type Course,
  type CourseDetailResponse,
  type CourseListResponse,
  type CourseProgressView,
  type FocusLessonMode,
  type GlossaryTerm,
  type JobAnalysisDraft,
  type JobPlan,
  type JobPlanListResponse,
  type JobPlanSummary,
  type ReviewResult,
  type UnitKind,
} from "../../src/shared/index.js";

const NOW = "2026-12-15T00:00:00.000Z";

const SECTION_TITLES = {
  problem: "问题：消息积压",
  model: "模型：事件流",
  mechanism: "机制：分区与持久化",
  implementation: "实现：生产与消费",
  boundary: "边界：何时不该用",
} as const;

export function makeCourse(
  id = "course-web-0001",
  overrides: Partial<Course> = {},
): Course {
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
      sections: UNIT_KINDS.map((kind) => ({
        kind,
        title: SECTION_TITLES[kind],
        focus: `${kind} focus`,
      })),
    },
    outlineMeta: {
      model: "test-model",
      promptId: "outline",
      promptVersion: "1",
    },
    progress: { currentUnitId: "problem", completedUnits: [] },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeProgressView(
  course: Course,
  activities: readonly ClientLearningEvent[] = [],
): CourseProgressView {
  const completed = new Set(course.progress.completedUnits);
  const explained = new Set(
    activities
      .filter((event) => event.type === "explanation")
      .map((event) => event.unitId),
  );
  const checks = new Map(
    UNIT_KINDS.map((unitId) => [
      unitId,
      {
        lastDefinitionIndex: -1,
        lastSkipIndex: -1,
        attemptCount: 0,
        latestCheckId: null as string | null,
      },
    ]),
  );
  const tasks = new Map(
    UNIT_KINDS.map((unitId) => [
      unitId,
      {
        lastDefinitionIndex: -1,
        lastSkipIndex: -1,
        attemptCount: 0,
        latestTaskId: null as string | null,
      },
    ]),
  );
  activities.forEach((event, index) => {
    if (!("unitId" in event)) return;
    const check = checks.get(event.unitId);
    if (!check) return;
    const task = tasks.get(event.unitId);
    if (event.type === "check.definition") {
      check.lastDefinitionIndex = index;
      check.latestCheckId = event.data.checkId;
    } else if (event.type === "check.attempt") {
      check.attemptCount += 1;
    } else if (event.type === "check.skip") {
      check.lastSkipIndex = index;
      if (check.latestCheckId === null && event.data.checkId !== null) {
        check.latestCheckId = event.data.checkId;
      }
    } else if (event.type === "task.definition" && task) {
      task.lastDefinitionIndex = index;
      task.latestTaskId = event.data.taskId;
    } else if (event.type === "task.attempt" && task) {
      task.attemptCount += 1;
    } else if (event.type === "task.skip" && task) {
      task.lastSkipIndex = index;
      if (task.latestTaskId === null && event.data.taskId !== null) {
        task.latestTaskId = event.data.taskId;
      }
    }
  });
  return {
    currentUnitId: course.progress.currentUnitId,
    completedUnits: [...course.progress.completedUnits],
    units: UNIT_KINDS.map((unitId) => {
      const check = checks.get(unitId);
      const task = tasks.get(unitId);
      const hasAttempts = (check?.attemptCount ?? 0) > 0;
      const definedAfterSkip =
        (check?.lastDefinitionIndex ?? -1) >
        (check?.lastSkipIndex ?? -1);
      const hasTaskAttempts = (task?.attemptCount ?? 0) > 0;
      const taskDefinedAfterSkip =
        (task?.lastDefinitionIndex ?? -1) > (task?.lastSkipIndex ?? -1);
      return {
        unitId,
        completed: completed.has(unitId),
        explanationAvailable: explained.has(unitId),
        checkStatus: hasAttempts
          ? "attempted"
          : check && check.lastDefinitionIndex >= 0 && definedAfterSkip
            ? "defined"
            : check && check.lastSkipIndex >= 0
              ? "skipped"
              : "not_started",
        attemptCount: check?.attemptCount ?? 0,
        latestCheckId: check?.latestCheckId ?? null,
        taskStatus: hasTaskAttempts
          ? "attempted"
          : task && task.lastDefinitionIndex >= 0 && taskDefinedAfterSkip
            ? "defined"
            : task && task.lastSkipIndex >= 0
              ? "skipped"
              : "not_started",
        taskAttemptCount: task?.attemptCount ?? 0,
        latestTaskId: task?.latestTaskId ?? null,
      };
    }),
  };
}

export function makeDetailResponse(
  course: Course,
  activities: ClientLearningEvent[] = [],
  rendered: Record<string, string> = {},
): CourseDetailResponse {
  return {
    course,
    activities,
    progress: makeProgressView(course, activities),
    rendered,
    warnings: [],
  };
}

export function makeExplanationActivity(
  unitId: UnitKind = "problem",
  content = "已有讲解内容",
  id = "event-explanation-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "explanation",
    data: { content },
    meta: {
      model: "test-model",
      promptId: "explain",
      promptVersion: "1",
    },
  };
}

export function makeChatActivity(
  unitId: UnitKind = "problem",
  question = "之前的追问",
  answer = "已有的回答",
  id = "event-chat-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "chat",
    data: {
      user: { content: question },
      assistant: { content: answer },
    },
    meta: {
      model: "test-model",
      promptId: "chat",
      promptVersion: "1",
    },
  };
}

export function makeCheckDefinitionActivity(
  unitId: UnitKind = "problem",
  checkId = "check-test-0001",
  question = "用自己的话解释这个单元的核心问题。",
  criteria: readonly string[] = ["说明了核心问题", "说明了关键机制"],
  id = "event-check-definition-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "check.definition",
    data: {
      checkId,
      question,
      criteria: [...criteria],
    },
    meta: {
      model: "test-model",
      promptId: "check.define",
      promptVersion: "1",
    },
  };
}

export function makeCheckAttemptActivity(
  unitId: UnitKind = "problem",
  checkId = "check-test-0001",
  submission = "我的回答",
  review: ReviewResult = {
    overall: "partial",
    criteria: [
      {
        criterion: "说明了核心问题",
        result: "met",
        evidence: "回答提到了核心问题",
        comment: "核心问题说清楚了",
        learningPlan: "用一个新的例子重述核心问题，并说明这个例子为什么不会改变结论。",
      },
      {
        criterion: "说明了关键机制",
        result: "partial",
        evidence: "回答提到了机制但没有展开",
        comment: "可以补充机制细节",
        learningPlan: "先回看当前讲解中关于关键机制的步骤，再用当前单元的例子补齐缺失环节后重答。",
      },
    ],
    feedback: "回答方向正确，但仍然比较概括。",
    nextStep: "补充关键机制的具体步骤。",
    referenceAnswer:
      "先说明这个单元要解决的核心问题，再用具体步骤解释关键机制，最后说明适用条件和边界。",
  },
  id = "event-check-attempt-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "check.attempt",
    data: {
      checkId,
      submission: { type: "text", content: submission },
      review,
    },
    meta: {
      model: "test-model",
      promptId: "check.review",
      promptVersion: "1",
    },
  };
}

export function makeFocusLessonActivity(
  unitId: UnitKind = "problem",
  attemptId = "event-check-attempt-0001",
  criterionIndex = 0,
  criterion = "说明了核心问题",
  learningPlan = "把核心问题迁移到一个新场景，说明结论的适用边界。",
  mode: FocusLessonMode = "extend",
  content = "## 学习目标\n\n已有微课内容。",
  id = "event-focus-lesson-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "focus.lesson",
    data: {
      attemptId,
      criterionIndex,
      mode,
      criterion,
      learningPlan,
      content,
    },
    meta: {
      model: "test-model",
      promptId: "focus.lesson",
      promptVersion: "1",
    },
  };
}

export function makeGlossaryActivity(
  id = "event-glossary-0001",
  terms: readonly GlossaryTerm[] = [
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
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    type: "glossary",
    data: {
      terms: [...terms],
    },
    meta: {
      model: "test-model",
      promptId: "glossary",
      promptVersion: "1",
    },
  };
}

export function makeTaskDefinitionActivity(
  unitId: UnitKind = "problem",
  taskId = "task-test-0001",
  id = "event-task-definition-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "task.definition",
    data: {
      taskId,
      title: "设计一个消息处理方案",
      goal: "为给定场景设计一个取舍清晰的方案。",
      deliverable: "一份包含目标、方案比较和取舍理由的设计文档。",
      constraints: ["不要运行代码", "至少比较一个替代方案"],
      hints: ["先列出目标和限制"],
      criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
    },
    meta: {
      model: "test-model",
      promptId: "task.define",
      promptVersion: "1",
    },
  };
}

export function makeTaskAttemptActivity(
  unitId: UnitKind = "problem",
  taskId = "task-test-0001",
  submission = "我的设计文档第一版。",
  id = "event-task-attempt-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "task.attempt",
    data: {
      taskId,
      submission: { type: "document", content: submission },
      review: {
        overall: "partial",
        criteria: [
          {
            criterion: "说明方案目标与边界",
            result: "met",
            evidence: "设计文档说明了目标与边界。",
            comment: "目标清楚。",
            learningPlan: "把目标迁移到另一个场景，检查边界是否变化。",
          },
          {
            criterion: "说明关键取舍及理由",
            result: "partial",
            evidence: "文档比较了一个替代方案，但理由不足。",
            comment: "需要补充取舍理由。",
            learningPlan: "补充替代方案代价比较后重提。",
          },
        ],
        feedback: "方案方向正确，但取舍理由还需补充。",
        nextStep: "补充取舍理由后重提。",
      },
    },
    meta: {
      model: "test-model",
      promptId: "task.review",
      promptVersion: "1",
    },
  };
}

export function makeTaskSkipActivity(
  unitId: UnitKind = "problem",
  taskId: string | null = null,
  id = "event-task-skip-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "task.skip",
    data: { taskId },
  };
}

export function makeExampleActivity(
  unitId: UnitKind = "problem",
  taskId = "task-test-0001",
  content = "## 完整示例\n\n## 推理过程\n\n## 常见错误\n\n## 对照评分标准\n\n已有示例内容。",
  id = "event-example-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "example",
    data: { taskId, content },
    meta: {
      model: "test-model",
      promptId: "example",
      promptVersion: "1",
    },
  };
}

export function makeCheckSkipActivity(
  unitId: UnitKind = "problem",
  checkId: string | null = null,
  id = "event-check-skip-0001",
): ClientLearningEvent {
  return {
    id,
    at: NOW,
    unitId,
    type: "check.skip",
    data: { checkId },
  };
}

export function makeListResponse(
  courses: Course[],
): CourseListResponse {
  return { courses, warnings: [] };
}

export const JOB_DESCRIPTION_SAMPLE =
  "负责消息系统可靠性，处理消息积压与重复消费。熟悉 Kafka 和 Redis。";

export function makeJobAnalysisDraft(
  overrides: Partial<JobAnalysisDraft> = {},
): JobAnalysisDraft {
  return {
    targetRole: "后端开发工程师（消息方向）",
    summary: "岗位主要解决消息可靠性问题，建议先学习 Kafka。",
    problems: [
      {
        title: "保证消息不丢失并处理重复消费",
        description: "岗位需要处理消息积压、重复消费和可靠性之间的取舍。",
        whyItMatters: "消息可靠性会影响订单和通知链路。",
        learningGoal:
          "能判断 Kafka 的消费位移、重复消费和消息不丢失之间的取舍。",
        primaryTechnology: "Kafka",
        skills: ["Kafka", "消息队列"],
        priority: "high",
        evidence: [
          {
            jobIndex: 0,
            quote: "负责消息系统可靠性，处理消息积压与重复消费。",
          },
        ],
      },
      {
        title: "处理缓存与数据库一致性",
        description: "岗位需要判断缓存和数据库的一致性处理方式。",
        whyItMatters: "缓存一致性会影响读请求的正确性。",
        learningGoal: "能判断缓存与数据库一致性方案的前提和失效边界。",
        primaryTechnology: "Redis",
        skills: ["Redis", "缓存"],
        priority: "medium",
        evidence: [
          {
            jobIndex: 0,
            quote: "熟悉 Kafka 和 Redis。",
          },
        ],
      },
    ],
    ...overrides,
  };
}

export function makeJobPlan(
  id = "job-plan-web-0001",
  overrides: Partial<JobPlan> = {},
): JobPlan {
  const draft = makeJobAnalysisDraft();
  return {
    schemaVersion: 1,
    id,
    level: "basics",
    jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
    analysis: {
      targetRole: draft.targetRole,
      summary: draft.summary,
      problems: draft.problems.map((problem, index) => ({
        ...problem,
        id: `job-problem-web-000${index + 1}`,
      })),
      meta: { model: "test-model", promptId: "job.analyze", promptVersion: "1" },
    },
    courseLinks: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeJobPlanSummary(plan: JobPlan): JobPlanSummary {
  return {
    id: plan.id,
    targetRole: plan.analysis.targetRole,
    summary: plan.analysis.summary,
    level: plan.level,
    problemCount: plan.analysis.problems.length,
    linkedCourseCount: plan.courseLinks.length,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}

export function makeJobPlanListResponse(
  plans: JobPlan[],
): JobPlanListResponse {
  return { plans: plans.map(makeJobPlanSummary), warnings: [] };
}
