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
import { screen, waitFor } from "@testing-library/react";
import "./setup.js";
import {
  makeCourse,
  makeDetailResponse,
  makeExplanationActivity,
  makeListResponse,
  makeTaskAttemptActivity,
  makeTaskDefinitionActivity,
  makeTaskSkipActivity,
} from "./fixtures.js";
import { renderApp } from "./render-app.js";
import type {
  ClientLearningEvent,
  TaskSpec,
} from "../../src/shared/index.js";

const API = "http://localhost:3000";
const server = setupServer();
const COURSE_ID = "course-task-web-0001";
const TASK_ID = "task-web-0001";
const TASK: TaskSpec = {
  taskId: TASK_ID,
  title: "设计一个消息处理方案",
  goal: "为给定场景设计一个取舍清晰的方案。",
  deliverable: "一份包含目标、方案比较和取舍理由的设计文档。",
  constraints: ["不要运行代码", "至少比较一个替代方案"],
  hints: ["先列出目标和限制"],
  criteria: ["说明方案目标与边界", "说明关键取舍及理由"],
};

function healthHandler() {
  return http.get(`${API}/api/health`, () =>
    HttpResponse.json({ status: "ok", configured: true, model: "demo-model" }),
  );
}

function makeTaskHarness(options: {
  readonly initialEvents?: readonly ClientLearningEvent[];
} = {}) {
  const course = makeCourse(COURSE_ID);
  const explanation = makeExplanationActivity("problem");
  const events: ClientLearningEvent[] = [
    ...(options.initialEvents ?? [explanation]),
  ];
  const rendered = { [explanation.id]: "<h2>已有讲解</h2>" };
  let currentDetail = makeDetailResponse(course, events, rendered);
  let attemptCount = 0;
  const attemptBodies: unknown[] = [];
  const control = { failGenerate: false };

  function rebuild() {
    currentDetail = makeDetailResponse(course, events, rendered);
  }

  server.use(
    http.get(`${API}/api/courses/${COURSE_ID}`, () =>
      HttpResponse.json(currentDetail),
    ),
    http.post(`${API}/api/courses/${COURSE_ID}/units/problem/task`, () => {
      if (control.failGenerate) {
        return HttpResponse.json(
          { error: { code: "model_error", message: "任务生成暂时失败" } },
          { status: 502 },
        );
      }
      const existing = events.find((event) => event.type === "task.definition");
      if (!existing) {
        events.push(makeTaskDefinitionActivity("problem", TASK_ID));
        rebuild();
      }
      return HttpResponse.json(
        { task: TASK },
        { status: existing ? 200 : 201 },
      );
    }),
    http.post(`${API}/api/courses/${COURSE_ID}/tasks/${TASK_ID}/attempts`, async ({ request }) => {
      const body = (await request.json()) as {
        submission: { type: "document"; content: string };
      };
      attemptBodies.push(body);
      attemptCount += 1;
      const event = makeTaskAttemptActivity(
        "problem",
        TASK_ID,
        body.submission.content,
        `event-task-attempt-000${attemptCount}`,
      );
      events.push(event);
      rebuild();
      return HttpResponse.json({ event, assessment: "feedback" });
    }),
    http.post(`${API}/api/courses/${COURSE_ID}/units/problem/task/skip`, () => {
      const definition = events.find((event) => event.type === "task.definition");
      const event = makeTaskSkipActivity(
        "problem",
        definition?.type === "task.definition" ? definition.data.taskId : null,
      );
      events.push(event);
      rebuild();
      return HttpResponse.json({ event });
    }),
  );

  return { course, control, attemptBodies };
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

describe("design document task page", () => {
  it("generates a task, submits a document, shows feedback, and supports revision", async () => {
    const harness = makeTaskHarness();
    const { user } = renderApp({
      route: `/courses/${COURSE_ID}/tasks/problem`,
    });

    const generateButton = await screen.findByRole("button", {
      name: "生成任务",
    });
    expect(generateButton).toBeEnabled();
    await user.click(generateButton);

    expect(
      await screen.findByRole("heading", { name: TASK.title }),
    ).toBeInTheDocument();
    expect(screen.getByText("评分标准")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "设计文档" })).toBeInTheDocument();

    await user.type(
      screen.getByRole("textbox", { name: "设计文档" }),
      "第一版设计文档",
    );
    await user.click(screen.getByRole("button", { name: "提交并获取反馈" }));

    expect(
      await screen.findByRole("heading", { name: "最近一次提交" }),
    ).toBeInTheDocument();
    expect(screen.getByText("第 1 次提交")).toBeInTheDocument();
    expect(screen.getByText("AI 按评分标准给出的反馈，不是客观验证。")).toBeInTheDocument();
    expect(screen.getByText(/修改计划：/)).toBeInTheDocument();
    expect(harness.attemptBodies).toHaveLength(1);
    expect(harness.attemptBodies[0]).toEqual({
      submission: { type: "document", content: "第一版设计文档" },
    });

    await user.click(screen.getByRole("button", { name: "修改并重提" }));
    const editor = screen.getByRole("textbox", { name: "设计文档" });
    expect(editor).toHaveValue("第一版设计文档");
    await user.clear(editor);
    await user.type(editor, "第二版设计文档");
    await user.click(screen.getByRole("button", { name: "提交并获取反馈" }));

    expect(await screen.findByText("第 2 次提交")).toBeInTheDocument();
    expect(screen.getByText("第二版设计文档")).toBeInTheDocument();
    expect(harness.attemptBodies).toHaveLength(2);
    expect(
      await screen.findByRole("heading", { name: "之前的提交" }),
    ).toBeInTheDocument();
    expect(screen.getByText("第 1 次提交")).toBeInTheDocument();
    expect(screen.getByText("第一版设计文档")).toBeInTheDocument();
  });

  it("lists previous submissions as expandable records with focus links", async () => {
    const explanation = makeExplanationActivity("problem");
    const definition = makeTaskDefinitionActivity("problem", TASK_ID);
    const first = makeTaskAttemptActivity(
      "problem",
      TASK_ID,
      "第一版设计文档",
      "event-task-attempt-0001",
    );
    const second = makeTaskAttemptActivity(
      "problem",
      TASK_ID,
      "第二版设计文档",
      "event-task-attempt-0002",
    );
    makeTaskHarness({
      initialEvents: [explanation, definition, first, second],
    });
    const { user } = renderApp({
      route: `/courses/${COURSE_ID}/tasks/problem`,
    });

    expect(
      await screen.findByRole("heading", { name: "之前的提交" }),
    ).toBeInTheDocument();
    expect(screen.getByText("第二版设计文档")).toBeInTheDocument();

    const summary = screen.getByText("第 1 次提交").closest("summary");
    expect(summary).not.toBeNull();
    const details = summary?.closest("details");
    await user.click(summary as HTMLElement);
    expect(details).toHaveAttribute("open");

    const extensionLinks = screen.getAllByRole("link", {
      name: "延伸学习：说明方案目标与边界",
    });
    expect(extensionLinks.map((link) => link.getAttribute("href"))).toEqual(
      expect.arrayContaining([
        `/courses/${COURSE_ID}/focus/event-task-attempt-0001/0`,
        `/courses/${COURSE_ID}/focus/event-task-attempt-0002/0`,
      ]),
    );

    const reinforcementLinks = screen.getAllByRole("link", {
      name: "补强学习：说明关键取舍及理由",
    });
    expect(reinforcementLinks.map((link) => link.getAttribute("href"))).toEqual(
      expect.arrayContaining([
        `/courses/${COURSE_ID}/focus/event-task-attempt-0001/1`,
        `/courses/${COURSE_ID}/focus/event-task-attempt-0002/1`,
      ]),
    );
  });

  it("skips a task, then resumes and generates it", async () => {
    makeTaskHarness();
    const { user } = renderApp({
      route: `/courses/${COURSE_ID}/tasks/problem`,
    });

    await user.click(
      await screen.findByRole("button", { name: "跳过任务" }),
    );
    expect(
      await screen.findByText("已跳过设计文档任务。之后仍然可以选择继续任务。"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "继续任务" }));
    expect(
      await screen.findByRole("heading", { name: TASK.title }),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "设计文档" })).toBeInTheDocument();
  });

  it("shows a generation error and allows retry", async () => {
    const harness = makeTaskHarness();
    harness.control.failGenerate = true;
    const { user } = renderApp({
      route: `/courses/${COURSE_ID}/tasks/problem`,
    });

    await user.click(await screen.findByRole("button", { name: "生成任务" }));
    expect(await screen.findByText("任务操作失败")).toBeInTheDocument();
    expect(screen.getByText("任务生成暂时失败")).toBeInTheDocument();

    harness.control.failGenerate = false;
    await user.click(screen.getByRole("button", { name: "生成任务" }));
    expect(
      await screen.findByRole("heading", { name: TASK.title }),
    ).toBeInTheDocument();
  });

  it("exposes the task entry and sidebar status on the learning page", async () => {
    const explanation = makeExplanationActivity("problem");
    const definition = makeTaskDefinitionActivity("problem", TASK_ID);
    const attempt = makeTaskAttemptActivity("problem", TASK_ID);
    makeTaskHarness({ initialEvents: [explanation, definition, attempt] });
    renderApp({
      route: `/courses/${COURSE_ID}/learn?section=problem`,
    });

    const entry = await screen.findByRole("link", {
      name: "进入设计文档任务",
    });
    expect(entry).toHaveAttribute(
      "href",
      `/courses/${COURSE_ID}/tasks/problem`,
    );
    expect(screen.getByText("任务：已提交（1 次）")).toBeInTheDocument();
  });

  it("does not show focus links for a legacy attempt without learning plans", async () => {
    const explanation = makeExplanationActivity("problem");
    const definition = makeTaskDefinitionActivity("problem", TASK_ID);
    const attempt = makeTaskAttemptActivity(
      "problem",
      TASK_ID,
      "旧设计文档",
      "event-task-attempt-legacy-0001",
    );
    if (attempt.type !== "task.attempt") {
      throw new Error("unexpected event type");
    }
    const legacyAttempt = {
      ...attempt,
      data: {
        ...attempt.data,
        review: {
          ...attempt.data.review,
          criteria: attempt.data.review.criteria.map(
            ({ learningPlan: _plan, ...criterion }) => criterion,
          ),
        },
      },
    };
    makeTaskHarness({
      initialEvents: [explanation, definition, legacyAttempt],
    });
    renderApp({
      route: `/courses/${COURSE_ID}/tasks/problem`,
    });

    expect(
      await screen.findByRole("heading", { name: "最近一次提交" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /补强学习|延伸学习/ }),
    ).not.toBeInTheDocument();
  });
});
