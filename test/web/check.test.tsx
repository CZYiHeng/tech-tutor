// @vitest-environment jsdom

import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import "./setup.js";
import {
  makeCheckAttemptActivity,
  makeCheckDefinitionActivity,
  makeCheckSkipActivity,
  makeCourse,
  makeDetailResponse,
  makeExplanationActivity,
  makeListResponse,
} from "./fixtures.js";
import { renderApp } from "./render-app.js";
import type {
  CheckQuestion,
  ClientLearningEvent,
  ReviewResult,
  UnitKind,
} from "../../src/shared/index.js";

const API = "http://localhost:3000";
const MODEL = "demo-model";
const server = setupServer();

const QUESTION: CheckQuestion = {
  checkId: "check-test-0001",
  question: "用自己的话解释这个单元的核心问题。",
  criteria: ["说明了核心问题", "说明了关键机制"],
};

const SECOND_REVIEW: ReviewResult = {
  overall: "correct",
  criteria: [
    {
      criterion: "说明了核心问题",
      result: "met",
      evidence: "第二次回答明确说明了核心问题。",
      comment: "核心问题清楚。",
      learningPlan: "把核心问题迁移到一个新场景，说明哪些条件变化会让答案不同。",
    },
    {
      criterion: "说明了关键机制",
      result: "met",
      evidence: "第二次回答补充了关键机制。",
      comment: "机制说明完整。",
      learningPlan: "给这个机制增加一个约束或反例，检验结论的适用边界。",
    },
  ],
  feedback: "第二次回答完整说明了两个要点。",
  nextStep: "可以把这个例子应用到自己的项目里。",
  referenceAnswer:
    "这个单元的核心问题可以用一句话概括，关键机制则要结合具体步骤和适用条件来说明。",
};

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function healthHandler() {
  return http.get(`${API}/api/health`, () =>
    HttpResponse.json({
      status: "ok",
      configured: true,
      model: MODEL,
    }),
  );
}

function detailUrl(id: string): string {
  return `${API}/api/courses/${id}`;
}

function stateUrl(id: string): string {
  return `${API}/api/courses/${id}/state`;
}

function checkUrl(id: string, unit: string): string {
  return `${API}/api/courses/${id}/units/${unit}/check`;
}

function skipUrl(id: string, unit: string): string {
  return `${API}/api/courses/${id}/units/${unit}/skip`;
}

function attemptUrl(id: string): string {
  return `${API}/api/courses/${id}/checks/${QUESTION.checkId}/attempts`;
}

function learnPath(id: string, section: string): string {
  return `/courses/${id}/learn?section=${section}`;
}

interface HarnessOptions {
  readonly id: string;
  readonly initialEvents?: readonly ClientLearningEvent[];
  readonly holdGenerate?: boolean;
  readonly holdAttempt?: boolean;
  readonly completedUnits?: readonly UnitKind[];
}

function makeCheckHarness(options: HarnessOptions) {
  const course = makeCourse(options.id, {
    progress: {
      currentUnitId: "problem",
      completedUnits: [...(options.completedUnits ?? [])],
    },
  });
  const explanation = makeExplanationActivity(
    "problem",
    "## 已有讲解",
    "event-check-explanation-0001",
  );
  const rendered = { [explanation.id]: "<h2>已有讲解</h2>" };
  const events: ClientLearningEvent[] = [
    ...(options.initialEvents ?? [explanation]),
  ];
  let currentCourse = course;
  let currentDetail = makeDetailResponse(
    currentCourse,
    events,
    rendered,
  );
  let attemptCount = 0;
  const stateBodies: unknown[] = [];
  const attemptBodies: unknown[] = [];
  const generateGate = deferred<void>();
  const attemptGate = deferred<void>();
  const control = {
    failGenerate: false,
    failAttempt: false,
    failSkip: false,
  };

  function rebuild() {
    currentDetail = makeDetailResponse(currentCourse, events, rendered);
  }

  server.use(
    http.get(detailUrl(course.id), () => HttpResponse.json(currentDetail)),
    http.post(checkUrl(course.id, "problem"), async () => {
      if (options.holdGenerate) await generateGate.promise;
      if (control.failGenerate) {
        return HttpResponse.json(
          {
            error: {
              code: "model_error",
              message: "模型服务暂时不可用",
            },
          },
          { status: 502 },
        );
      }
      if (
        !events.some(
          (event) =>
            event.type === "check.definition" &&
            event.unitId === "problem",
        )
      ) {
        events.push(
          makeCheckDefinitionActivity(
            "problem",
            QUESTION.checkId,
            QUESTION.question,
            QUESTION.criteria,
            "event-check-definition-0001",
          ),
        );
        rebuild();
      }
      return HttpResponse.json({ check: QUESTION }, { status: 201 });
    }),
    http.post(attemptUrl(course.id), async ({ request }) => {
      const body = (await request.json()) as {
        submission: { type: "text"; content: string };
      };
      attemptBodies.push(body);
      if (options.holdAttempt) await attemptGate.promise;
      if (control.failAttempt) {
        return HttpResponse.json(
          {
            error: {
              code: "model_error",
              message: "评审服务暂时不可用",
            },
          },
          { status: 502 },
        );
      }
      attemptCount += 1;
      const event =
        attemptCount === 1
          ? makeCheckAttemptActivity(
              "problem",
              QUESTION.checkId,
              body.submission.content,
              undefined,
              "event-check-attempt-0001",
            )
          : makeCheckAttemptActivity(
              "problem",
              QUESTION.checkId,
              body.submission.content,
              SECOND_REVIEW,
              "event-check-attempt-0002",
            );
      events.push(event);
      rebuild();
      return HttpResponse.json({ event, assessment: "feedback" });
    }),
    http.post(skipUrl(course.id, "problem"), () => {
      if (control.failSkip) {
        return HttpResponse.json(
          {
            error: {
              code: "model_error",
              message: "跳过操作暂时失败",
            },
          },
          { status: 502 },
        );
      }
      const definition = events
        .filter(
          (event): event is Extract<
            ClientLearningEvent,
            { type: "check.definition" }
          > => event.type === "check.definition",
        )
        .at(-1);
      const event = makeCheckSkipActivity(
        "problem",
        definition?.data.checkId ?? null,
        "event-check-skip-0001",
      );
      events.push(event);
      rebuild();
      return HttpResponse.json({ event });
    }),
    http.patch(stateUrl(course.id), async ({ request }) => {
      const body = (await request.json()) as {
        currentUnitId: UnitKind;
        completedUnits: UnitKind[];
      };
      stateBodies.push(body);
      currentCourse = {
        ...currentCourse,
        progress: {
          currentUnitId: body.currentUnitId,
          completedUnits: body.completedUnits,
        },
      };
      rebuild();
      return HttpResponse.json({ course: currentCourse });
    }),
  );

  return {
    course,
    control,
    stateBodies,
    attemptBodies,
    resolveGenerate: () => generateGate.resolve(),
    resolveAttempt: () => attemptGate.resolve(),
  };
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  server.use(
    healthHandler(),
    http.get(`${API}/api/courses`, () =>
      HttpResponse.json(makeListResponse([])),
    ),
  );
});

describe("self-check panel", () => {
  it("generates a check, submits an answer, shows feedback, and retries", async () => {
    const harness = makeCheckHarness({
      id: "course-check-flow-0001",
      holdGenerate: true,
      holdAttempt: true,
    });
    const { user } = renderApp({
      route: learnPath(harness.course.id, "problem"),
    });

    expect(
      await screen.findByRole("button", { name: "生成自检" }),
    ).toBeEnabled();
    expect(screen.getAllByText("自检：未开始").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "生成自检" }));
    expect(await screen.findByText("生成中")).toBeInTheDocument();
    expect(screen.getByText("正在生成自检…")).toBeInTheDocument();

    await act(async () => {
      harness.resolveGenerate();
    });
    expect(
      await screen.findByText("用自己的话解释这个单元的核心问题。"),
    ).toBeInTheDocument();
    expect(screen.getByText("说明了核心问题")).toBeInTheDocument();
    expect(screen.getByText("说明了关键机制")).toBeInTheDocument();
    expect(screen.getByText("待回答")).toBeInTheDocument();
    expect(screen.getByText("自检：待回答")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "参考作答" })).not.toBeInTheDocument();
    expect(screen.queryByText(/referencePoints/)).not.toBeInTheDocument();

    const firstAnswer = "它让消费可以并行，同时保留分区内顺序。";
    await user.type(screen.getByLabelText("你的答案"), firstAnswer);
    await user.click(screen.getByRole("button", { name: "提交答案" }));
    expect(await screen.findByText("评审中")).toBeInTheDocument();
    expect(screen.getByText("正在评审答案…")).toBeInTheDocument();

    await act(async () => {
      harness.resolveAttempt();
    });
    expect(await screen.findByText("第 1 次尝试")).toBeInTheDocument();
    expect(screen.getByText("部分达到")).toBeInTheDocument();
    expect(
      screen.getByText("回答方向正确，但仍然比较概括。"),
    ).toBeInTheDocument();
    expect(screen.getByText("补充关键机制的具体步骤。")).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: "针对性学习计划" }),
    ).toBeInTheDocument();
    expect(screen.getByText("先补强")).toBeInTheDocument();
    expect(screen.getByText("可以延伸")).toBeInTheDocument();
    expect(
      screen.getByText(
        "先回看当前讲解中关于关键机制的步骤，再用当前单元的例子补齐缺失环节后重答。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "用一个新的例子重述核心问题，并说明这个例子为什么不会改变结论。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "延伸学习：说明了核心问题" }),
    ).toHaveAttribute(
      "href",
      `/courses/${harness.course.id}/focus/event-check-attempt-0001/0`,
    );
    expect(
      screen.getByRole("link", { name: "补强学习：说明了关键机制" }),
    ).toHaveAttribute(
      "href",
      `/courses/${harness.course.id}/focus/event-check-attempt-0001/1`,
    );
    expect(
      screen.getAllByText("AI 按评分标准给出的反馈，不是客观验证。").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("region", { name: "参考作答" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "先说明这个单元要解决的核心问题，再用具体步骤解释关键机制，最后说明适用条件和边界。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "AI 根据题目、评分标准和参考要点生成，不是唯一正确答案，也不是客观验证。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("自检：已尝试（1 次）")).toBeInTheDocument();
    expect(harness.attemptBodies[0]).toEqual({
      submission: { type: "text", content: firstAnswer },
    });
    expect(screen.queryByLabelText("你的答案")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "再试一次" }));
    expect(await screen.findByLabelText("你的答案")).toBeInTheDocument();
    const secondAnswer = "分区支持并行消费，也决定了 key 的顺序边界。";
    await user.type(screen.getByLabelText("你的答案"), secondAnswer);
    await user.click(screen.getByRole("button", { name: "提交答案" }));

    expect(await screen.findByText("第 2 次尝试")).toBeInTheDocument();
    expect(screen.getByText("达到标准")).toBeInTheDocument();
    expect(
      screen.getByText("第二次回答完整说明了两个要点。"),
    ).toBeInTheDocument();
    expect(screen.getByText("自检：已尝试（2 次）")).toBeInTheDocument();
    expect(screen.getByText("可以延伸")).toBeInTheDocument();
    expect(screen.queryByText("先补强")).not.toBeInTheDocument();
    expect(harness.attemptBodies[1]).toEqual({
      submission: { type: "text", content: secondAnswer },
    });
    expect(document.body.textContent).not.toContain("referencePoints");
  });

  it("keeps the question form after a failed generation or review and can retry", async () => {
    const harness = makeCheckHarness({
      id: "course-check-failure-0001",
    });
    const { user } = renderApp({
      route: learnPath(harness.course.id, "problem"),
    });
    await screen.findByRole("button", { name: "生成自检" });

    harness.control.failGenerate = true;
    await user.click(screen.getByRole("button", { name: "生成自检" }));
    expect(await screen.findByText("自检操作失败")).toBeInTheDocument();
    expect(screen.getByText("模型服务暂时不可用")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "生成自检" }),
    ).toBeInTheDocument();

    harness.control.failGenerate = false;
    await user.click(screen.getByRole("button", { name: "生成自检" }));
    expect(
      await screen.findByText("用自己的话解释这个单元的核心问题。"),
    ).toBeInTheDocument();

    const answer = "一次失败后保留的回答。";
    await user.type(screen.getByLabelText("你的答案"), answer);
    harness.control.failAttempt = true;
    await user.click(screen.getByRole("button", { name: "提交答案" }));
    expect(await screen.findByText("评审服务暂时不可用")).toBeInTheDocument();
    expect(screen.getByLabelText("你的答案")).toHaveValue(answer);
    expect(screen.queryByText("第 1 次尝试")).not.toBeInTheDocument();

    harness.control.failAttempt = false;
    await user.click(screen.getByRole("button", { name: "提交答案" }));
    expect(await screen.findByText("第 1 次尝试")).toBeInTheDocument();
    expect(screen.getByText("部分达到")).toBeInTheDocument();
  });

  it("keeps legacy review feedback readable without a learning plan", async () => {
    const legacyReview: ReviewResult = {
      overall: "partial",
      criteria: [
        {
          criterion: "说明了核心问题",
          result: "met",
          evidence: "历史回答提到了核心问题。",
          comment: "核心问题清楚。",
        },
        {
          criterion: "说明了关键机制",
          result: "partial",
          evidence: "历史回答没有展开机制。",
          comment: "机制还需要补充。",
        },
      ],
      feedback: "这是旧版本生成的反馈。",
      nextStep: "补充机制细节后再试一次。",
    };
    const harness = makeCheckHarness({
      id: "course-check-legacy-plan-0001",
      initialEvents: [
        makeExplanationActivity(
          "problem",
          "## 已有讲解",
          "event-check-explanation-0001",
        ),
        makeCheckDefinitionActivity(
          "problem",
          QUESTION.checkId,
          QUESTION.question,
          QUESTION.criteria,
          "event-check-definition-legacy-0001",
        ),
        makeCheckAttemptActivity(
          "problem",
          QUESTION.checkId,
          "历史回答",
          legacyReview,
          "event-check-attempt-legacy-0001",
        ),
      ],
    });

    renderApp({ route: learnPath(harness.course.id, "problem") });

    expect(await screen.findByText("第 1 次尝试")).toBeInTheDocument();
    expect(screen.getByText("这是旧版本生成的反馈。")).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "针对性学习计划" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "参考作答" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /延伸学习|补强学习/ }),
    ).not.toBeInTheDocument();
  });

  it("skips before generation and can still continue into a check", async () => {
    const harness = makeCheckHarness({
      id: "course-check-skip-0001",
    });
    const { user } = renderApp({
      route: learnPath(harness.course.id, "problem"),
    });
    await screen.findByRole("button", { name: "生成自检" });

    harness.control.failSkip = true;
    await user.click(screen.getByRole("button", { name: "跳过自检" }));
    expect(await screen.findByText("跳过操作暂时失败")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "跳过自检" }),
    ).toBeInTheDocument();
    harness.control.failSkip = false;

    await user.click(screen.getByRole("button", { name: "跳过自检" }));
    expect(await screen.findByText("已跳过")).toBeInTheDocument();
    expect(screen.getByText("自检：已跳过")).toBeInTheDocument();
    expect(
      screen.getByText("已跳过自检。之后仍然可以选择继续自检。"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "继续自检" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "完成本单元" }),
    ).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "继续自检" }));
    expect(
      await screen.findByText("用自己的话解释这个单元的核心问题。"),
    ).toBeInTheDocument();
    expect(screen.getByText("自检：待回答")).toBeInTheDocument();
    expect(screen.getByLabelText("你的答案")).toBeInTheDocument();
  });

  it("starts the self-check from the chat quick entry", async () => {
    const harness = makeCheckHarness({
      id: "course-check-shortcut-0001",
    });
    const { user } = renderApp({
      route: learnPath(harness.course.id, "problem"),
    });
    await screen.findByRole("button", { name: "生成自检" });

    await user.click(
      await screen.findByRole("button", { name: "检查一下" }),
    );
    expect(
      await screen.findByText("用自己的话解释这个单元的核心问题。"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("你的答案")).toBeInTheDocument();
    expect(screen.getByText("自检：待回答")).toBeInTheDocument();
  });

  it("skips a generated check and can resume it without generating again", async () => {
    const harness = makeCheckHarness({
      id: "course-check-resume-0001",
    });
    const { user } = renderApp({
      route: learnPath(harness.course.id, "problem"),
    });
    await user.click(
      await screen.findByRole("button", { name: "生成自检" }),
    );
    await screen.findByText("用自己的话解释这个单元的核心问题。");

    await user.click(screen.getByRole("button", { name: "跳过自检" }));
    expect(await screen.findByText("已跳过")).toBeInTheDocument();
    expect(
      screen.getByText("已跳过自检。可以继续学习，也可以稍后回来作答。"),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("你的答案")).not.toBeInTheDocument();
    expect(
      screen.getByText("用自己的话解释这个单元的核心问题。"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "继续自检" }));
    expect(await screen.findByLabelText("你的答案")).toBeInTheDocument();
    expect(
      screen.getByText("已跳过自检；提交答案后会记录为已尝试。"),
    ).toBeInTheDocument();
    expect(screen.getByText("自检：已跳过")).toBeInTheDocument();
  });

  it("completes a skipped unit and exposes the export link", async () => {
    const harness = makeCheckHarness({
      id: "course-check-complete-0001",
      initialEvents: [
        makeExplanationActivity(
          "problem",
          "## 已有讲解",
          "event-check-explanation-0001",
        ),
        makeCheckSkipActivity("problem", null, "event-check-skip-0001"),
      ],
    });
    const { user } = renderApp({
      route: learnPath(harness.course.id, "problem"),
    });

    const completeButton = await screen.findByRole("button", {
      name: "完成本单元",
    });
    expect(screen.getByText("自检：已跳过")).toBeInTheDocument();
    expect(completeButton).toBeEnabled();

    await user.click(completeButton);
    await waitFor(() => {
      expect(harness.stateBodies).toEqual([
        { currentUnitId: "problem", completedUnits: ["problem"] },
      ]);
    });
    expect(await screen.findByText("1/5")).toBeInTheDocument();
    expect(screen.getAllByText("已完成").length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: "完成本单元" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("自检：已跳过")).toBeInTheDocument();

    const exportLink = screen.getByRole("link", {
      name: "导出 Markdown",
    });
    expect(exportLink).toHaveAttribute(
      "href",
      `/api/courses/${harness.course.id}/export`,
    );
  });
});
