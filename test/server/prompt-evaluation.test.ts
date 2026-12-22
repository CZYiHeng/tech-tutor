import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import {
  checkDefineUseCase,
  createPromptRegistry,
  DEFAULT_PROMPTS_DIR,
  exampleUseCase,
  explainUseCase,
  focusLessonUseCase,
  glossaryUseCase,
  jobAnalyzeUseCase,
  outlineUseCase,
  taskDefineUseCase,
  taskFocusLessonUseCase,
  PROMPT_MANIFEST_FILE,
  promptManifestSchema,
  type TutorAI,
} from "../../src/server/ai/index.js";
import {
  reviewRequestSchema,
  type GenerationMeta,
  type JobAnalysisDraft,
  type RubricReviewer,
} from "../../src/shared/index.js";
import {
  createDeterministicAssertion,
} from "../../eval/assertions.js";
import {
  createTutorEvalProvider,
  createTutorJudgeProvider,
  type EvalProviderRuntime,
} from "../../eval/providers.js";
import {
  buildEvalReport,
  compareEvalReports,
  parseEvalReport,
  renderEvalReportMarkdown,
  type EvalReport,
} from "../../eval/report.js";
import { createEvalRuntime } from "../../eval/runtime.js";
import {
  EVAL_SCENARIOS,
  findEvalScenario,
  KAFKA_OUTLINE,
  KAFKA_PROBLEM_EXPLANATION,
} from "../../eval/scenarios.js";
import {
  buildEvalTestSuite,
  EVAL_PROMPT_MARKER,
} from "../../eval/suite.js";
import { FakeModelRunner } from "./fake-model-runner.js";
import {
  FakeRubricReviewer,
  makeReviewResult,
} from "./fake-rubric-reviewer.js";

const META = (
  promptId: string,
  promptVersion = "1",
): GenerationMeta => ({
  model: "fake-model",
  promptId,
  promptVersion,
});

const FAKE_EXPLANATION = [
  "# 消息积压",
  "",
  KAFKA_PROBLEM_EXPLANATION,
  "",
  KAFKA_PROBLEM_EXPLANATION,
  "",
  KAFKA_PROBLEM_EXPLANATION,
].join("\n");

const CHECK_DRAFT = {
  question: "旧同步调用在高峰期为什么会把上下游一起拖慢？",
  criteria: [
    "说明上游等待下游时会占用资源",
    "说明 Kafka 日志如何改变生产和消费的等待关系",
  ],
  referencePoints: [
    "同步调用需要等待下游处理完成。",
    "Kafka 将消息写入分区日志，消费者按消费进度读取。",
  ],
};

const TASK_DRAFT = {
  title: "设计消息积压处理方案",
  goal: "为高峰期消息积压设计可落地的处理方案。",
  deliverable: "包含目标、方案比较、取舍和验证方式的设计文档。",
  constraints: ["不要运行代码", "至少比较一个替代方案"],
  hints: ["先列出业务对顺序的要求"],
  criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
  referencePoints: ["明确目标与不做的范围", "比较至少两个替代方案的代价"],
};

const FAKE_FOCUS_LESSON = [
  "## 学习目标",
  "",
  "补上 Kafka 日志保留和消费进度带来的代价。",
  "",
  "## 核心讲解",
  "",
  "Kafka 让生产者不必同步等待消费者，但消息留在日志中，消费者需要按进度自己读取。",
  "生产与消费解耦以后，重复消费、分区内顺序和积压都需要设计处理，不能只看吞吐提升。",
  "",
  "## 例子",
  "",
  "同一个订单事件如果被重复投递，消费者必须用幂等键避免重复扣款；消费者重启时，分区内顺序也会影响处理结果。",
  "",
  "## 小练习",
  "",
  "用一个支付场景说明：如果 Kafka 只保证写入成功，为什么消费端仍然要自己处理重复和顺序？",
].join("\n");

const FAKE_EXAMPLE = [
  "## 完整示例",
  "",
  "这是一个围绕消息积压处理任务的设计文档示例。目标是保证高峰期不阻塞上游，同时明确不做的范围。",
  "方案比较中，我们比较了同步重试、引入消息队列和使用 Kafka 分区日志三种方式，说明各自的代价与适用条件。",
  "示例假设同一订单的消息需要按顺序处理，因此选择按订单 ID 分区，并说明热点分区带来的取舍和验证方式。",
  "",
  "## 推理过程",
  "",
  "先从任务目标与约束出发列出必须满足的顺序要求，再比较不同方案的等待关系、恢复成本和运维复杂度，最后选择与约束最匹配的方案。",
  "示例明确记录假设，哪些结论需要根据真实负载和团队能力核实，不把一种做法说成唯一答案。",
  "",
  "## 常见错误",
  "",
  "1. 只写方案名称，不说明目标与边界。",
  "2. 只列一个方案，不比较替代方案的代价。",
  "3. 不说明哪些指标或观察方式可以验证方案是否有效。",
  "",
  "## 对照评分标准",
  "",
  "1. 说明方案目标与边界：示例开头写清了目标、服务对象和不做的范围。",
  "2. 说明关键取舍及理由：示例比较了替代方案，并解释了选择按订单 ID 分区的理由与代价。",
].join("\n");

const FAKE_GLOSSARY = {
  terms: [
    {
      term: "RAII",
      definition: "用对象的生命周期自动管理加锁和释放等资源。",
      role: "让资源在作用域结束时自动归还，异常路径也一样。",
      problem: "避免忘记解锁、提前返回或异常导致资源泄漏。",
    },
    {
      term: "std::mutex",
      definition: "C++ 标准库提供的互斥量。",
      role: "保护临界区，使同一时刻只有一个线程进入。",
      problem: "避免多个线程无同步地修改同一份共享数据。",
    },
    {
      term: "std::condition_variable",
      definition: "让线程在条件不成立时释放锁并等待的通知工具。",
      role: "协调线程先后，等待队列非空或某项工作完成等条件。",
      problem: "避免忙等浪费 CPU，并配合谓词处理虚假唤醒。",
    },
    {
      term: "std::atomic",
      definition: "对单个对象提供原子操作的类型。",
      role: "用 fetch_add 等操作完成简单的无锁计数或标志更新。",
      problem: "避免简单计数上的数据竞争，但不能替代多变量不变量所需的锁。",
    },
    {
      term: "std::future",
      definition: "代表一个尚未完成的异步结果。",
      role: "让调用者等待任务完成并取回结果。",
      problem: "简化一次性异步任务的结果传递和等待。",
    },
    {
      term: "seq_cst",
      definition: "顺序一致性的内存序，是原子操作的默认内存序。",
      role: "约束原子操作的重排和可见性。",
      problem: "让初学者先有一个默认的、较强的一致性模型可依赖。",
    },
  ],
};

function makeFakeJobAnalysis(
  jobDescriptions: readonly string[],
): JobAnalysisDraft {
  const quote = (jobDescriptions[0] ?? "").slice(0, 200);
  return {
    targetRole: "后端开发工程师",
    summary: "岗位主要解决消息系统的可靠性问题，建议先学习 Kafka。",
    problems: [
      {
        title: "保证消息不丢失并处理重复消费",
        description: "岗位需要处理消息积压、重复消费和消息丢失问题。",
        whyItMatters: "消息可靠性会影响订单和下游链路。",
        learningGoal: "能判断 Kafka 的消息可靠性取舍。",
        primaryTechnology: "Kafka",
        skills: ["Kafka", "消息队列"],
        priority: "high",
        evidence: [{ jobIndex: 0, quote }],
      },
    ],
  };
}

function makeFakeReview(criteria: readonly string[]) {
  return makeReviewResult(criteria, {
    overall: "partial",
    criteria: criteria.map((criterion, index) => ({
      criterion,
      result: index === criteria.length - 1 ? "missing" : "met",
      evidence:
        index === criteria.length - 1
          ? "答案没有提到代价。"
          : "答案提到了相关内容。",
      comment:
        index === criteria.length - 1
          ? "缺少对代价的说明。"
          : "覆盖了这条标准。",
      learningPlan:
        index === criteria.length - 1
          ? "先补看日志型持久化的代价，再用一个积压场景重答，说明重复、顺序与积压分别从哪里来。"
          : "把这条解耦结论迁移到一个需要削峰的新场景，说明它成立的前提和失效边界。",
    })),
    feedback: "回答说明了同步调用的压力和日志解耦，但漏掉了代价。",
    nextStep: "补充 Kafka 的重复、顺序和积压代价。",
  });
}

function makeFakeRuntime(): EvalProviderRuntime {
  const tutorAI: TutorAI = {
    async outline() {
      return { outline: KAFKA_OUTLINE, meta: META("outline") };
    },
    async explain() {
      return {
        meta: META("explain"),
        chunks: (async function* () {
          yield FAKE_EXPLANATION;
        })(),
      };
    },
    async chat() {
      throw new Error("chat is not part of the P15 scenario set");
    },
    async defineCheck() {
      return { draft: CHECK_DRAFT, meta: META("check.define") };
    },
    async defineTask() {
      return { draft: TASK_DRAFT, meta: META("task.define") };
    },
    async example() {
      return {
        meta: META("example"),
        chunks: (async function* () {
          yield FAKE_EXAMPLE;
        })(),
      };
    },
    async focusLesson() {
      return {
        meta: META("focus.lesson"),
        chunks: (async function* () {
          yield FAKE_FOCUS_LESSON;
        })(),
      };
    },
    async taskFocusLesson() {
      return {
        meta: META("task.focus.lesson"),
        chunks: (async function* () {
          yield FAKE_FOCUS_LESSON;
        })(),
      };
    },
    async glossary() {
      return { glossary: FAKE_GLOSSARY, meta: META("glossary") };
    },
    async jobAnalyze(input) {
      return {
        draft: makeFakeJobAnalysis(input.jobDescriptions),
        meta: META("job.analyze"),
      };
    },
  };
  const reviewer: RubricReviewer = new FakeRubricReviewer(
    async (input) => ({
      review: makeFakeReview(input.criteria),
      meta: META("check.review", "3"),
    }),
  );
  const taskReviewer: RubricReviewer = new FakeRubricReviewer(
    async (input) => ({
      review: makeFakeReview(input.criteria),
      meta: META("task.review"),
    }),
  );
  return {
    tutorAI,
    reviewer,
    taskReviewer,
    promptManifestDigest: "fake-manifest-digest",
  };
}

async function readPromptManifest() {
  const raw = await readFile(
    path.join(DEFAULT_PROMPTS_DIR, PROMPT_MANIFEST_FILE),
    "utf8",
  );
  return promptManifestSchema.parse(JSON.parse(raw));
}

describe("prompt evaluation setup", () => {
  it("covers the current prompt kinds and uses the existing prompt versions", async () => {
    const kinds = EVAL_SCENARIOS.map((scenario) => scenario.kind);
    expect([...new Set(kinds)].sort()).toEqual([
      "check.define",
      "example",
      "explain",
      "focus",
      "glossary",
      "job.analyze",
      "outline",
      "review",
      "task-focus",
      "task.define",
      "task.review",
    ]);
    expect(new Set(EVAL_SCENARIOS.map((scenario) => scenario.id)).size).toBe(
      EVAL_SCENARIOS.length,
    );

    const outline = findEvalScenario("outline-kafka-basics");
    const explain = findEvalScenario("explain-kafka-problem");
    const checkDefine = findEvalScenario("check-define-kafka-problem");
    const review = findEvalScenario("check-review-kafka-partial");
    const reinforceFocus = findEvalScenario("focus-reinforce-kafka-cost");
    const extendFocus = findEvalScenario("focus-extend-kafka-pressure");
    const glossary = findEvalScenario("glossary-cpp-concurrency");
    const taskDefine = findEvalScenario("task-define-kafka-problem");
    const taskReview = findEvalScenario("task-review-kafka-partial");
    const example = findEvalScenario("example-task-kafka-problem");
    const taskReinforceFocus = findEvalScenario(
      "task-focus-reinforce-kafka-boundary",
    );
    const taskExtendFocus = findEvalScenario(
      "task-focus-extend-kafka-alternatives",
    );
    const jobAnalyze = findEvalScenario("job-analyze-backend-reliability");
    if (
      !outline ||
      !explain ||
      !checkDefine ||
      !review ||
      !reinforceFocus ||
      !extendFocus ||
      !glossary ||
      !taskDefine ||
      !taskReview ||
      !example ||
      !taskReinforceFocus ||
      !taskExtendFocus ||
      !jobAnalyze
    ) {
      throw new Error("fixed scenarios missing");
    }
    expect(outlineUseCase.inputSchema.safeParse(outline.input).success).toBe(true);
    expect(explainUseCase.inputSchema.safeParse(explain.input).success).toBe(true);
    expect(checkDefineUseCase.inputSchema.safeParse(checkDefine.input).success).toBe(true);
    expect(reviewRequestSchema.safeParse(review.input).success).toBe(true);
    expect(focusLessonUseCase.inputSchema.safeParse(reinforceFocus.input).success).toBe(true);
    expect(focusLessonUseCase.inputSchema.safeParse(extendFocus.input).success).toBe(true);
    expect(glossaryUseCase.inputSchema.safeParse(glossary.input).success).toBe(true);
    expect(taskDefineUseCase.inputSchema.safeParse(taskDefine.input).success).toBe(true);
    expect(reviewRequestSchema.safeParse(taskReview.input).success).toBe(true);
    expect(exampleUseCase.inputSchema.safeParse(example.input).success).toBe(true);
    expect(
      taskFocusLessonUseCase.inputSchema.safeParse(taskReinforceFocus.input)
        .success,
    ).toBe(true);
    expect(
      taskFocusLessonUseCase.inputSchema.safeParse(taskExtendFocus.input)
        .success,
    ).toBe(true);
    expect(jobAnalyzeUseCase.inputSchema.safeParse(jobAnalyze.input).success).toBe(
      true,
    );

    const prompts = await createPromptRegistry();
    const refs = new Set(
      prompts.list().map((prompt) => `${prompt.id}@${prompt.version}`),
    );
    for (const ref of [
      "outline@1",
      "explain@1",
      "check.define@1",
      "check.review@3",
      "focus.lesson@1",
      "task.focus.lesson@1",
      "example@1",
      "glossary@1",
      "task.define@1",
      "task.review@1",
      "job.analyze@1",
    ]) {
      expect(refs.has(ref)).toBe(true);
    }
    expect(JSON.stringify(EVAL_SCENARIOS)).not.toContain("你是 TechTutor");
    expect(EVAL_PROMPT_MARKER).toContain("{{scenarioId}}");
  });

  it("fails fast when the real model is not configured", async () => {
    await expect(createEvalRuntime({})).rejects.toThrow(/模型尚未配置/);
  });
});

describe("deterministic evaluation assertions", () => {
  const outlineScenario = findEvalScenario("outline-kafka-basics");
  const explainScenario = findEvalScenario("explain-kafka-problem");
  const defineScenario = findEvalScenario("check-define-kafka-problem");
  const reviewScenario = findEvalScenario("check-review-kafka-partial");
  const focusScenario = findEvalScenario("focus-reinforce-kafka-cost");
  const glossaryScenario = findEvalScenario("glossary-cpp-concurrency");
  const taskDefineScenario = findEvalScenario("task-define-kafka-problem");
  const taskReviewScenario = findEvalScenario("task-review-kafka-partial");
  const exampleScenario = findEvalScenario("example-task-kafka-problem");
  const jobAnalyzeScenario = findEvalScenario(
    "job-analyze-backend-reliability",
  );
  if (
    !outlineScenario ||
    !explainScenario ||
    !defineScenario ||
    !reviewScenario ||
    !focusScenario ||
    !glossaryScenario ||
    !taskDefineScenario ||
    !taskReviewScenario ||
    !exampleScenario
    || !jobAnalyzeScenario
  ) {
    throw new Error("fixed scenarios missing");
  }

  it("checks outline JSON and the fixed five-unit contract", () => {
    const check = createDeterministicAssertion(outlineScenario);
    expect(check(JSON.stringify(KAFKA_OUTLINE)).pass).toBe(true);
    const invalid = {
      ...KAFKA_OUTLINE,
      sections: KAFKA_OUTLINE.sections.slice(0, 4),
    };
    expect(check(JSON.stringify(invalid)).pass).toBe(false);
  });

  it("checks job analysis JSON and letter-for-letter evidence", () => {
    const check = createDeterministicAssertion(jobAnalyzeScenario);
    const valid = makeFakeJobAnalysis(
      jobAnalyzeScenario.input.jobDescriptions,
    );
    expect(check(JSON.stringify(valid)).pass).toBe(true);
    const invalid = {
      ...valid,
      problems: [
        {
          ...valid.problems[0]!,
          evidence: [{ jobIndex: 0, quote: "岗位描述里没有这句话" }],
        },
      ],
    };
    expect(check(JSON.stringify(invalid)).pass).toBe(false);
  });

  it("checks explanation length, Markdown heading, and forbidden embeds", () => {
    const check = createDeterministicAssertion(explainScenario);
    expect(FAKE_EXPLANATION.length).toBeGreaterThan(300);
    expect(check(FAKE_EXPLANATION).pass).toBe(true);
    expect(check("# 太短").pass).toBe(false);
    expect(
      check(`${FAKE_EXPLANATION}\n\n<script>alert(1)</script>`).pass,
    ).toBe(false);
    expect(
      check(`${FAKE_EXPLANATION}\n\n![图](https://example.com/a.png)`).pass,
    ).toBe(false);
  });

  it("checks self-check draft shape and criteria counts", () => {
    const check = createDeterministicAssertion(defineScenario);
    expect(check(JSON.stringify(CHECK_DRAFT)).pass).toBe(true);
    expect(
      check(JSON.stringify({ ...CHECK_DRAFT, criteria: CHECK_DRAFT.criteria.slice(0, 1) })).pass,
    ).toBe(false);
    expect(
      check(JSON.stringify({ ...CHECK_DRAFT, criteria: [CHECK_DRAFT.criteria[0], CHECK_DRAFT.criteria[0]] })).pass,
    ).toBe(false);
  });

  it("checks review criteria, overall consistency, and feedback specificity", () => {
    const check = createDeterministicAssertion(reviewScenario);
    const review = makeFakeReview(reviewScenario.input.criteria);
    expect(check(JSON.stringify(review)).pass).toBe(true);
    const changedCriteria = {
      ...review,
      criteria: review.criteria.map((criterion, index) =>
        index === 0
          ? { ...criterion, criterion: "被答案改写的标准" }
          : criterion,
      ),
    };
    expect(check(JSON.stringify(changedCriteria)).pass).toBe(false);
    expect(
      check(JSON.stringify({ ...review, overall: "correct" })).pass,
    ).toBe(false);
    expect(
      check(JSON.stringify({ ...review, feedback: "继续努力" })).pass,
    ).toBe(false);
    const withoutPlan = {
      ...review,
      criteria: review.criteria.map(({ learningPlan: _plan, ...criterion }) => criterion),
    };
    expect(check(JSON.stringify(withoutPlan)).pass).toBe(false);
    const withoutReferenceAnswer = { ...review };
    delete withoutReferenceAnswer.referenceAnswer;
    expect(check(JSON.stringify(withoutReferenceAnswer)).pass).toBe(false);
  });

  it("checks focus lesson structure and safe formatting", () => {
    const check = createDeterministicAssertion(focusScenario);
    expect(check(FAKE_FOCUS_LESSON).pass).toBe(true);
    expect(check("# 只有标题").pass).toBe(false);
    expect(
      check(`${FAKE_FOCUS_LESSON}\n\n<script>alert(1)</script>`).pass,
    ).toBe(false);
    expect(
      check(`${FAKE_FOCUS_LESSON}\n\n![图](https://example.com/a.png)`).pass,
    ).toBe(false);
  });

  it("checks task focus lesson structure and safe formatting", () => {
    const taskFocusScenario = findEvalScenario(
      "task-focus-reinforce-kafka-boundary",
    );
    if (!taskFocusScenario) throw new Error("task focus scenario missing");
    const check = createDeterministicAssertion(taskFocusScenario);
    expect(check(FAKE_FOCUS_LESSON).pass).toBe(true);
    expect(check("# 只有标题").pass).toBe(false);
    expect(
      check(`${FAKE_FOCUS_LESSON}\n\n<script>alert(1)</script>`).pass,
    ).toBe(false);
  });

  it("checks example structure and safe formatting", () => {
    const check = createDeterministicAssertion(exampleScenario);
    expect(check(FAKE_EXAMPLE).pass).toBe(true);
    expect(check("# 只有标题").pass).toBe(false);
    expect(
      check(`${FAKE_EXAMPLE}\n\n<script>alert(1)</script>`).pass,
    ).toBe(false);
    expect(
      check(`${FAKE_EXAMPLE}\n\n![图](https://example.com/a.png)`).pass,
    ).toBe(false);
  });

  it("checks glossary structure, unique terms and required keywords", () => {
    const check = createDeterministicAssertion(glossaryScenario);
    expect(check(JSON.stringify(FAKE_GLOSSARY)).pass).toBe(true);
    expect(
      check(
        JSON.stringify({
          terms: [FAKE_GLOSSARY.terms[0], FAKE_GLOSSARY.terms[0]],
        }),
      ).pass,
    ).toBe(false);
    expect(
      check(
        JSON.stringify({
          terms: FAKE_GLOSSARY.terms.filter((term) => term.term !== "RAII"),
        }),
      ).pass,
    ).toBe(false);
    expect(check("不是 JSON").pass).toBe(false);
  });

  it("checks task definition structure and unique criteria", () => {
    const check = createDeterministicAssertion(taskDefineScenario);
    expect(check(JSON.stringify(TASK_DRAFT)).pass).toBe(true);
    expect(
      check(
        JSON.stringify({
          ...TASK_DRAFT,
          criteria: [TASK_DRAFT.criteria[0], TASK_DRAFT.criteria[0]],
        }),
      ).pass,
    ).toBe(false);
    expect(
      check(
        JSON.stringify({
          ...TASK_DRAFT,
          referencePoints: [],
        }),
      ).pass,
    ).toBe(false);
  });

  it("checks task review criteria and learning plans", () => {
    const check = createDeterministicAssertion(taskReviewScenario);
    const review = makeFakeReview(taskReviewScenario.input.criteria);
    expect(check(JSON.stringify(review)).pass).toBe(true);
    const withoutReferenceAnswer = { ...review };
    delete withoutReferenceAnswer.referenceAnswer;
    expect(check(JSON.stringify(withoutReferenceAnswer)).pass).toBe(true);
    expect(
      check(
        JSON.stringify({
          ...review,
          criteria: review.criteria.map((criterion, index) =>
            index === 0
              ? { ...criterion, criterion: "被改写的标准" }
              : criterion,
          ),
        }),
      ).pass,
    ).toBe(false);
  });
});

describe("evaluation providers", () => {
  it("dispatches every scenario through TutorAI and records prompt metadata", async () => {
    const runtime = makeFakeRuntime();
    const provider = createTutorEvalProvider(runtime);

    const expectedPromptByKind: Record<string, string> = {
      outline: "outline",
      explain: "explain",
      "check.define": "check.define",
      example: "example",
      review: "check.review",
      focus: "focus.lesson",
      "task-focus": "task.focus.lesson",
      glossary: "glossary",
      "task.define": "task.define",
      "task.review": "task.review",
      "job.analyze": "job.analyze",
    };
    for (const scenario of EVAL_SCENARIOS) {
      const response = await provider(
        "marker",
        { vars: { scenarioId: scenario.id } } as never,
        undefined,
      );
      expect(response.error).toBeUndefined();
      expect(response.output).toBeTruthy();
      expect(response.metadata).toMatchObject({
        scenarioId: scenario.id,
        kind: scenario.kind,
        promptId: expectedPromptByKind[scenario.kind],
        promptVersion:
          scenario.kind === "review" ? "3" : "1",
        model: "fake-model",
        promptManifestDigest: "fake-manifest-digest",
      });
    }

    const missing = await provider(
      "marker",
      { vars: {} } as never,
      undefined,
    );
    expect(missing.error).toContain("scenarioId");
    const unknown = await provider(
      "marker",
      { vars: { scenarioId: "missing-scenario" } } as never,
      undefined,
    );
    expect(unknown.error).toContain("未知评测场景");
  });

  it("uses the same configured model runner for LLM rubric grading", async () => {
    const runner = new FakeModelRunner();
    const grader = createTutorJudgeProvider(runner);

    const response = await grader("grade this output", undefined, undefined);

    expect(response.output).toBe("fake response");
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.generateCalls[0]?.messages).toEqual([
      { role: "user", content: "grade this output" },
    ]);
    expect(runner.generateCalls[0]?.options).toMatchObject({ temperature: 0 });
  });
});

describe("Promptfoo evaluation and report", () => {
  let promptfooConfigDir: string;
  let evaluatePromptfoo: typeof import("promptfoo").evaluate;
  const previousEnv = {
    configDir: process.env.PROMPTFOO_CONFIG_DIR,
    telemetry: process.env.PROMPTFOO_DISABLE_TELEMETRY,
    update: process.env.PROMPTFOO_DISABLE_UPDATE,
    metadata: process.env.METADATA_SERVER_DETECTION,
  };

  beforeAll(async () => {
    promptfooConfigDir = await mkdtemp(
      path.join(tmpdir(), "tech-tutor-promptfoo-"),
    );
    process.env.PROMPTFOO_CONFIG_DIR = promptfooConfigDir;
    process.env.PROMPTFOO_DISABLE_TELEMETRY = "1";
    process.env.PROMPTFOO_DISABLE_UPDATE = "1";
    process.env.METADATA_SERVER_DETECTION = "none";
    ({ evaluate: evaluatePromptfoo } = await import("promptfoo"));
  });

  afterAll(async () => {
    await rm(promptfooConfigDir, { recursive: true, force: true });
    const restore = (key: string, previous: string | undefined) => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    };
    restore("PROMPTFOO_CONFIG_DIR", previousEnv.configDir);
    restore("PROMPTFOO_DISABLE_TELEMETRY", previousEnv.telemetry);
    restore("PROMPTFOO_DISABLE_UPDATE", previousEnv.update);
    restore("METADATA_SERVER_DETECTION", previousEnv.metadata);
  });

  it("runs the suite offline with fake providers and produces a comparable report", async () => {
    const judgeRunner = new FakeModelRunner({
      generate: async () =>
        JSON.stringify({ pass: true, score: 1, reason: "fake judge" }),
    });
    const evaluateProvider = createTutorEvalProvider(makeFakeRuntime());
    const judgeProvider = createTutorJudgeProvider(judgeRunner);
    const suite = buildEvalTestSuite(evaluateProvider, judgeProvider);

    const evalRecord = await evaluatePromptfoo(suite, {
      cache: false,
      maxConcurrency: 1,
      showProgressBar: false,
    });

    expect(evalRecord.results).toHaveLength(EVAL_SCENARIOS.length);
    expect(evalRecord.results.every((result) => result.success)).toBe(true);
    expect(judgeRunner.generateCalls.length).toBeGreaterThanOrEqual(
      EVAL_SCENARIOS.length,
    );

    const report = buildEvalReport({
      evalId: evalRecord.id,
      results: evalRecord.results,
      model: "fake-model",
      promptManifest: await readPromptManifest(),
      promptManifestDigest: "fake-manifest-digest",
    });

    expect(report.summary).toEqual({
      total: EVAL_SCENARIOS.length,
      passed: EVAL_SCENARIOS.length,
      failed: 0,
      errors: 0,
    });
    expect(report.scenarios.every((scenario) => scenario.success)).toBe(true);
    expect(
      report.scenarios.map((scenario) => scenario.prompt?.id),
    ).toEqual([
      "outline",
      "explain",
      "check.define",
      "check.review",
      "focus.lesson",
      "focus.lesson",
      "task.focus.lesson",
      "task.focus.lesson",
      "glossary",
      "task.define",
      "task.review",
      "example",
      "job.analyze",
      "job.analyze",
    ]);
    expect(
      report.scenarios.every((scenario) => scenario.assertions.length === 2),
    ).toBe(true);
    expect(
      report.scenarios[0]?.assertions.some(
        (assertion) =>
          assertion.type === "llm-rubric" &&
          assertion.reason.includes("fake judge"),
      ),
    ).toBe(true);

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("apiKey");
    expect(serialized).not.toContain("baseUrl");
    expect(serialized).not.toContain("TUTOR_API_KEY");

    const markdown = renderEvalReportMarkdown(report);
    expect(markdown).toContain("## 人工复核");
    expect(markdown).toContain("LLM rubric 只是辅助信号");
    const parsed = parseEvalReport(JSON.stringify(report));
    expect(parsed.evalId).toBe(report.evalId);

    const changed: EvalReport = {
      ...report,
      promptManifestDigest: "changed-manifest-digest",
      scenarios: report.scenarios.map((scenario, index) =>
        index === 0 ? { ...scenario, success: false } : scenario,
      ),
    };
    const comparison = compareEvalReports(report, changed).join("\n");
    expect(comparison).toContain("提示词清单：已变化");
    expect(comparison).toContain("outline-kafka-basics：通过 → 未通过");
  });
});
