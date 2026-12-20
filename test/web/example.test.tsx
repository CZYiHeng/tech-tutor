// @vitest-environment jsdom

import { act, render, screen, waitFor } from "@testing-library/react";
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
import type {
  ClientLearningEvent,
  CourseDetailResponse,
} from "../../src/shared/index.js";
import {
  makeCourse,
  makeDetailResponse,
  makeExampleActivity,
  makeExplanationActivity,
  makeTaskAttemptActivity,
  makeTaskDefinitionActivity,
} from "./fixtures.js";
import { renderApp } from "./render-app.js";
import { createTestSseStream } from "./sse-stream.js";
import "./setup.js";

const API = "http://localhost:3000";
const COURSE_ID = "course-example-web-0001";
const TASK_ID = "task-example-web-0001";
const server = setupServer();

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

function exampleUrl(id: string, unit = "problem"): string {
  return `${API}/api/courses/${id}/units/${unit}/example`;
}

function examplePath(id: string, unit = "problem"): string {
  return `/courses/${id}/examples/${unit}`;
}

function makeExampleDetail(options: {
  readonly task?: boolean;
  readonly attempt?: boolean;
  readonly example?: boolean;
} = {}): CourseDetailResponse {
  const course = makeCourse(COURSE_ID);
  const activities: ClientLearningEvent[] = [
    makeExplanationActivity(
      "problem",
      "## 已有讲解",
      "event-example-web-explanation-0001",
    ),
  ];
  const rendered: Record<string, string> = {};

  if (options.task !== false) {
    activities.push(
      makeTaskDefinitionActivity(
        "problem",
        TASK_ID,
        "event-example-web-task-definition-0001",
      ),
    );
  }
  if (options.attempt !== false && options.task !== false) {
    activities.push(
      makeTaskAttemptActivity(
        "problem",
        TASK_ID,
        "我的设计文档第一版。",
        "event-example-web-task-attempt-0001",
      ),
    );
  }
  if (options.example !== false && options.attempt !== false) {
    const example = makeExampleActivity(
      "problem",
      TASK_ID,
      "## 完整示例\n\n已有示例正文。\n\n## 推理过程\n\n推理。\n\n## 常见错误\n\n错误。\n\n## 对照评分标准\n\n对照。",
      "event-example-web-example-0001",
    );
    activities.push(example);
    rendered[example.id] = "<h2>完整示例</h2><p>已有示例正文。</p>";
  }

  return makeDetailResponse(course, activities, rendered);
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

describe("example learning page", () => {
  it("explains that a design document task is required first", async () => {
    const detail = makeExampleDetail({ task: false, attempt: false, example: false });
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
    );

    renderApp({ route: examplePath(COURSE_ID) });

    expect(
      await screen.findByRole("heading", { level: 1, name: "示例学习" }),
    ).toBeInTheDocument();
    expect(screen.getByText("还没有设计文档任务")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "进入设计文档任务" }),
    ).toHaveAttribute("href", `/courses/${COURSE_ID}/tasks/problem`);
  });

  it("asks for a first task submission before the example can be generated", async () => {
    const detail = makeExampleDetail({ attempt: false, example: false });
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
    );

    renderApp({ route: examplePath(COURSE_ID) });

    expect(
      await screen.findByText("先提交一次设计文档"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "生成示例" }),
    ).not.toBeInTheDocument();
  });

  it("shows an existing example without starting generation", async () => {
    const detail = makeExampleDetail();
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
    );

    renderApp({ route: examplePath(COURSE_ID) });

    expect(
      await screen.findByRole("heading", { level: 2, name: "完整示例" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已有示例正文。")).toBeInTheDocument();
    expect(screen.getByText("已保存")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成示例" })).not.toBeInTheDocument();
  });

  it("generates only after the button is clicked and saves the result", async () => {
    const detail = makeExampleDetail({ example: false });
    const stream = createTestSseStream();
    let requests = 0;
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
      http.post(exampleUrl(COURSE_ID), ({ request }) => {
        requests += 1;
        request.signal.addEventListener(
          "abort",
          () => stream.close(),
          { once: true },
        );
        return stream.response;
      }),
    );
    const { user } = renderApp({ route: examplePath(COURSE_ID) });

    const generate = await screen.findByRole("button", { name: "生成示例" });
    expect(requests).toBe(0);
    await user.click(generate);
    expect(requests).toBe(1);
    expect(await screen.findByText("正在生成示例…")).toBeInTheDocument();

    await emit(stream, "delta", { text: "## 完整示例\n\n自动生成的示例。" });
    expect(await screen.findByText(/自动生成的示例/)).toBeInTheDocument();

    const example = makeExampleActivity(
      "problem",
      TASK_ID,
      "## 完整示例\n\n自动生成的示例。",
      "event-example-web-live-0001",
    );
    await emitDone(stream, {
      event: example,
      html: "<h2>完整示例</h2><p>自动生成的示例。</p>",
    });

    expect(
      await screen.findByRole("heading", { level: 2, name: "完整示例" }),
    ).toBeInTheDocument();
    expect(screen.getByText("自动生成的示例。")).toBeInTheDocument();
    expect(screen.getByText("已保存")).toBeInTheDocument();
    expect(requests).toBe(1);
  });

  it("stops generation without saving and can retry", async () => {
    const detail = makeExampleDetail({ example: false });
    const streams: Array<ReturnType<typeof createTestSseStream>> = [];
    let requests = 0;
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
      http.post(exampleUrl(COURSE_ID), ({ request }) => {
        requests += 1;
        const stream = createTestSseStream();
        streams.push(stream);
        request.signal.addEventListener(
          "abort",
          () => stream.close(),
          { once: true },
        );
        return stream.response;
      }),
    );
    const { user } = renderApp({ route: examplePath(COURSE_ID) });

    await user.click(await screen.findByRole("button", { name: "生成示例" }));
    await waitFor(() => expect(requests).toBe(1));
    await screen.findByText("正在生成示例…");
    const first = streams[0];
    if (!first) throw new Error("first stream was not started");
    await emit(first, "delta", { text: "半截示例" });
    expect(await screen.findByText("半截示例")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "停止生成" }));
    expect(
      await screen.findByText("已取消生成，当前没有保存任何示例内容。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("半截示例")).not.toBeInTheDocument();
    expect(requests).toBe(1);

    await user.click(screen.getByRole("button", { name: "重试" }));
    await waitFor(() => expect(requests).toBe(2));
    await screen.findByText("正在生成示例…");
    const second = streams[1];
    if (!second) throw new Error("retry stream was not started");
    const example = makeExampleActivity(
      "problem",
      TASK_ID,
      "## 完整示例\n\n重试后的示例。",
      "event-example-web-retry-0001",
    );
    await emitDone(second, {
      event: example,
      html: "<h2>完整示例</h2><p>重试后的示例。</p>",
    });

    expect(
      await screen.findByRole("heading", { level: 2, name: "完整示例" }),
    ).toBeInTheDocument();
    expect(screen.getByText("重试后的示例。")).toBeInTheDocument();
    expect(requests).toBe(2);
  });

  it("shows a generation error and keeps the task readable", async () => {
    const detail = makeExampleDetail({ example: false });
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
      http.post(exampleUrl(COURSE_ID), () =>
        HttpResponse.json(
          {
            error: {
              code: "example_attempt_required",
              message: "请先提交一次设计文档并查看评审。",
            },
          },
          { status: 409 },
        ),
      ),
    );
    const { user } = renderApp({ route: examplePath(COURSE_ID) });

    await user.click(await screen.findByRole("button", { name: "生成示例" }));

    expect(await screen.findByText("示例生成失败")).toBeInTheDocument();
    expect(screen.getByText("请先提交一次设计文档并查看评审。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
    expect(screen.getByText("设计一个消息处理方案")).toBeInTheDocument();
  });

  it("shows the example entry on the learning page", async () => {
    const detail = makeExampleDetail();
    server.use(
      http.get(detailUrl(COURSE_ID), () => HttpResponse.json(detail)),
    );

    renderApp({ route: `/courses/${COURSE_ID}/learn?section=problem` });

    expect(
      await screen.findByRole("heading", { level: 2, name: "示例学习" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已有示例")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "进入示例学习" }),
    ).toHaveAttribute("href", examplePath(COURSE_ID));
  });
});
