// @vitest-environment jsdom

import { StrictMode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, act, waitFor } from "@testing-library/react";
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
import { MemoryRouter } from "react-router-dom";
import { App } from "../../src/web/App.js";
import { createQueryClient } from "../../src/web/lib/query-client.js";
import {
  makeCheckAttemptActivity,
  makeCheckDefinitionActivity,
  makeCourse,
  makeDetailResponse,
  makeExplanationActivity,
  makeFocusLessonActivity,
  makeTaskAttemptActivity,
  makeTaskDefinitionActivity,
} from "./fixtures.js";
import { renderApp } from "./render-app.js";
import { createTestSseStream } from "./sse-stream.js";
import "./setup.js";
import type {
  ClientLearningEvent,
  CourseDetailResponse,
  ReviewResult,
} from "../../src/shared/index.js";

const API = "http://localhost:3000";
const COURSE_ID = "course-focus-web-0001";
const ATTEMPT_ID = "event-check-attempt-focus-0001";
const CHECK_ID = "check-focus-web-0001";
const TASK_ID = "task-focus-web-0001";
const TASK_ATTEMPT_ID = "event-task-attempt-focus-web-0001";
const server = setupServer();

const review: ReviewResult = {
  overall: "partial",
  criteria: [
    {
      criterion: "说明了核心问题",
      result: "met",
      evidence: "回答提到了核心问题。",
      comment: "核心问题清楚。",
      learningPlan: "把核心问题迁移到一个新场景，说明结论的适用边界。",
    },
    {
      criterion: "说明了关键机制",
      result: "partial",
      evidence: "回答提到了机制，但没有展开。",
      comment: "需要补充机制步骤。",
      learningPlan: "先回看关键机制，再用当前例子补齐步骤后重答。",
    },
  ],
  feedback: "核心问题清楚，机制还需要补充。",
  nextStep: "补充关键机制后再试一次。",
};

function healthHandler() {
  return http.get(`${API}/api/health`, () =>
    HttpResponse.json({
      status: "ok",
      configured: true,
      model: "demo-model",
    }),
  );
}

function detailUrl(id: string): string {
  return `${API}/api/courses/${id}`;
}

function focusLessonUrl(id: string): string {
  return `${API}/api/courses/${id}/focus-lessons`;
}

function focusPath(id: string, attemptId: string, index: number): string {
  return `/courses/${id}/focus/${attemptId}/${index}`;
}

function makeFocusedDetail(options: {
  readonly plan?: boolean;
  readonly focus?: boolean;
} = {}): CourseDetailResponse {
  const course = makeCourse(COURSE_ID);
  const explanation = makeExplanationActivity(
    "problem",
    "## 已有讲解",
    "event-focus-web-explanation-0001",
  );
  const definition = makeCheckDefinitionActivity(
    "problem",
    CHECK_ID,
    "用自己的话解释这个单元的核心问题。",
    ["说明了核心问题", "说明了关键机制"],
    "event-focus-web-definition-0001",
  );
  const attempt = makeCheckAttemptActivity(
    "problem",
    CHECK_ID,
    "我的回答",
    options.plan === false
      ? {
          ...review,
          criteria: review.criteria.map(
            ({ learningPlan: _learningPlan, ...criterion }) => criterion,
          ),
        }
      : review,
    ATTEMPT_ID,
  );
  const activities: ClientLearningEvent[] = [explanation, definition, attempt];
  const rendered: Record<string, string> = {};
  if (options.focus !== false) {
    const focus = makeFocusLessonActivity(
      "problem",
      ATTEMPT_ID,
      0,
      "说明了核心问题",
      "把核心问题迁移到一个新场景，说明结论的适用边界。",
      "extend",
      "## 学习目标\n\n已有微课正文。",
      "event-focus-web-lesson-0001",
    );
    activities.push(focus);
    rendered[focus.id] = "<h2>学习目标</h2><p>已有微课正文。</p>";
  }
  return makeDetailResponse(course, activities, rendered);
}

function makeTaskFocusedDetail(): CourseDetailResponse {
  const course = makeCourse(COURSE_ID);
  const explanation = makeExplanationActivity(
    "problem",
    "## 已有讲解",
    "event-focus-task-explanation-0001",
  );
  const definition = makeTaskDefinitionActivity(
    "problem",
    TASK_ID,
    "event-focus-task-definition-0001",
  );
  const attempt = makeTaskAttemptActivity(
    "problem",
    TASK_ID,
    "我的设计文档",
    TASK_ATTEMPT_ID,
  );
  return makeDetailResponse(course, [explanation, definition, attempt], {});
}

async function emit(
  stream: ReturnType<typeof createTestSseStream>,
  event: string,
  data: unknown,
) {
  await act(async () => {
    stream.sendEvent(event, data);
  });
}

async function emitDone(
  stream: ReturnType<typeof createTestSseStream>,
  data: unknown,
) {
  await act(async () => {
    stream.sendEvent("done", data);
    stream.close();
  });
}

function renderStrict(route: string) {
  const queryClient = createQueryClient();
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[route]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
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
  server.use(healthHandler());
});

describe("focus lesson page", () => {
  it("shows an existing micro-lesson without starting generation", async () => {
    const detail = makeFocusedDetail();
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
    );

    renderApp({
      route: focusPath(COURSE_ID, ATTEMPT_ID, 0),
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "针对性微课" }),
    ).toBeInTheDocument();
    expect(screen.getByText("延伸学习")).toBeInTheDocument();
    expect(
      screen.getByText("把核心问题迁移到一个新场景，说明结论的适用边界。"),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 2, name: "学习目标" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已有微课正文。")).toBeInTheDocument();
    expect(screen.queryByText("正在生成针对性微课…")).not.toBeInTheDocument();
  });

  it("auto-generates once in StrictMode and saves the result into the course view", async () => {
    const detail = makeFocusedDetail({ focus: false });
    const stream = createTestSseStream();
    let requests = 0;
    let body: unknown;
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
      http.post(focusLessonUrl(COURSE_ID), async ({ request }) => {
        requests += 1;
        body = await request.json();
        request.signal.addEventListener(
          "abort",
          () => {
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
    );

    renderStrict(focusPath(COURSE_ID, ATTEMPT_ID, 0));

    expect(
      await screen.findByText("正在生成针对性微课…"),
    ).toBeInTheDocument();
    expect(requests).toBe(1);
    expect(body).toEqual({ attemptId: ATTEMPT_ID, criterionIndex: 0 });
    await emit(stream, "delta", {
      text: "## 学习目标\n\n自动生成的微课。",
    });
    const focus = makeFocusLessonActivity(
      "problem",
      ATTEMPT_ID,
      0,
      "说明了核心问题",
      "把核心问题迁移到一个新场景，说明结论的适用边界。",
      "extend",
      "## 学习目标\n\n自动生成的微课。",
      "event-focus-web-live-0001",
    );
    await emitDone(stream, {
      event: focus,
      html: "<h2>学习目标</h2><p>自动生成的微课。</p>",
    });

    expect(
      await screen.findByRole("heading", { level: 2, name: "学习目标" }),
    ).toBeInTheDocument();
    expect(screen.getByText("自动生成的微课。")).toBeInTheDocument();
    expect(screen.getByText("已保存，可以稍后继续阅读。")).toBeInTheDocument();
    expect(requests).toBe(1);
  });

  it("shows a generation error and keeps the plan readable", async () => {
    const detail = makeFocusedDetail({ focus: false });
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
      http.post(focusLessonUrl(COURSE_ID), () =>
        HttpResponse.json(
          {
            error: {
              code: "generation_in_progress",
              message: "课程正在生成内容，请稍后再试",
            },
          },
          { status: 409 },
        ),
      ),
    );

    renderApp({ route: focusPath(COURSE_ID, ATTEMPT_ID, 0) });

    expect(await screen.findByText("微课生成失败")).toBeInTheDocument();
    expect(screen.getByText("课程正在生成内容，请稍后再试")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新生成" })).toBeInTheDocument();
    expect(
      screen.getByText("把核心问题迁移到一个新场景，说明结论的适用边界。"),
    ).toBeInTheDocument();
  });

  it("stops generation without saving and can retry from the page", async () => {
    const detail = makeFocusedDetail({ focus: false });
    const streams: Array<ReturnType<typeof createTestSseStream>> = [];
    let requests = 0;
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
      http.post(focusLessonUrl(COURSE_ID), ({ request }) => {
        requests += 1;
        const stream = createTestSseStream();
        streams.push(stream);
        request.signal.addEventListener(
          "abort",
          () => {
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
    );
    const { user } = renderApp({
      route: focusPath(COURSE_ID, ATTEMPT_ID, 0),
    });

    await screen.findByText("正在生成针对性微课…");
    const first = streams[0];
    if (!first) throw new Error("first stream was not started");
    await emit(first, "delta", { text: "半截微课" });
    expect(await screen.findByText("半截微课")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "停止生成" }));
    expect(
      await screen.findByText("已取消生成，当前没有保存任何微课内容。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("半截微课")).not.toBeInTheDocument();
    expect(requests).toBe(1);

    await user.click(screen.getByRole("button", { name: "重新生成" }));
    await waitFor(() => expect(requests).toBe(2));
    expect(
      await screen.findByText("正在生成针对性微课…"),
    ).toBeInTheDocument();
    const second = streams[1];
    if (!second) throw new Error("retry stream was not started");
    const focus = makeFocusLessonActivity(
      "problem",
      ATTEMPT_ID,
      0,
      "说明了核心问题",
      "把核心问题迁移到一个新场景，说明结论的适用边界。",
      "extend",
      "## 学习目标\n\n重试后的微课。",
      "event-focus-web-retry-0001",
    );
    await emitDone(second, {
      event: focus,
      html: "<h2>学习目标</h2><p>重试后的微课。</p>",
    });

    expect(
      await screen.findByRole("heading", { level: 2, name: "学习目标" }),
    ).toBeInTheDocument();
    expect(screen.getByText("重试后的微课。")).toBeInTheDocument();
    expect(requests).toBe(2);
  });

  it("explains that a legacy review without a plan cannot open a micro-lesson", async () => {
    const detail = makeFocusedDetail({ plan: false, focus: false });
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
    );

    renderApp({ route: focusPath(COURSE_ID, ATTEMPT_ID, 0) });

    expect(await screen.findByText("无法打开针对性微课")).toBeInTheDocument();
    expect(
      screen.getByText(/这条评审反馈没有学习计划/),
    ).toBeInTheDocument();
  });

  it("supports task review plans and returns to the task page", async () => {
    const detail = makeTaskFocusedDetail();
    const stream = createTestSseStream();
    let requests = 0;
    let body: unknown;
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
      http.post(focusLessonUrl(COURSE_ID), async ({ request }) => {
        requests += 1;
        body = await request.json();
        request.signal.addEventListener(
          "abort",
          () => {
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
    );

    renderStrict(focusPath(COURSE_ID, TASK_ATTEMPT_ID, 1));

    expect(
      await screen.findByRole("heading", { level: 1, name: "针对性微课" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "返回任务评审" }),
    ).toHaveAttribute("href", `/courses/${COURSE_ID}/tasks/problem`);
    expect(
      screen.getByText(/AI 根据你这次设计文档任务的标准/),
    ).toBeInTheDocument();
    expect(screen.getByText("设计一个消息处理方案")).toBeInTheDocument();
    expect(
      await screen.findByText("正在生成针对性微课…"),
    ).toBeInTheDocument();
    expect(requests).toBe(1);
    expect(body).toEqual({ attemptId: TASK_ATTEMPT_ID, criterionIndex: 1 });

    await emit(stream, "delta", {
      text: "## 学习目标\n\n任务自动微课。",
    });
    const focus = makeFocusLessonActivity(
      "problem",
      TASK_ATTEMPT_ID,
      1,
      "说明关键取舍及理由",
      "补充替代方案的代价比较，并说明为什么选择当前方案。",
      "reinforce",
      "## 学习目标\n\n任务自动微课。",
      "event-focus-web-task-live-0001",
    );
    await emitDone(stream, {
      event: focus,
      html: "<h2>学习目标</h2><p>任务自动微课。</p>",
    });

    expect(
      await screen.findByRole("heading", { level: 2, name: "学习目标" }),
    ).toBeInTheDocument();
    expect(screen.getByText("任务自动微课。")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "回到任务评审" }),
    ).toHaveAttribute("href", `/courses/${COURSE_ID}/tasks/problem`);
    expect(requests).toBe(1);
  });
});
