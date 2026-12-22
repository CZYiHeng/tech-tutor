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
import type { UnitKind } from "../../src/shared/index.js";
import "./setup.js";
import {
  makeChatActivity,
  makeCourse,
  makeDetailResponse,
  makeExplanationActivity,
  makeListResponse,
} from "./fixtures.js";
import { renderApp } from "./render-app.js";
import { createTestSseStream } from "./sse-stream.js";

const API = "http://localhost:3000";
const MODEL = "demo-model";
const server = setupServer();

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

function explanationUrl(id: string, unit: string): string {
  return `${API}/api/courses/${id}/units/${unit}/explanation`;
}

function chatUrl(id: string): string {
  return `${API}/api/courses/${id}/chat`;
}

function learnPath(id: string, section: string): string {
  return `/courses/${id}/learn?section=${section}`;
}

function streamHandler(stream: ReturnType<typeof createTestSseStream>) {
  return ({ request }: { request: Request }) => {
    request.signal.addEventListener(
      "abort",
      () => {
        stream.close();
      },
      { once: true },
    );
    return stream.response;
  };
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
  server.use(
    healthHandler(),
    http.get(`${API}/api/courses`, () =>
      HttpResponse.json(makeListResponse([])),
    ),
  );
});

describe("learning page", () => {
  it("shows the unit sidebar, explanation, chat history, and quick prompts", async () => {
    const course = makeCourse("course-learn-history-0001");
    const explanation = makeExplanationActivity(
      "problem",
      "## 旧讲解\n\n已有讲解正文",
      "event-history-explanation-0001",
    );
    const chat = makeChatActivity(
      "problem",
      "之前的问题",
      "之前的回答",
      "event-history-chat-0001",
    );
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(
          makeDetailResponse(course, [explanation, chat], {
            [explanation.id]: "<h2>旧讲解</h2><p>已有讲解正文</p>",
            [chat.id]: "<p>之前的回答</p>",
          }),
        ),
      ),
    );

    renderApp({ route: learnPath(course.id, "problem") });

    expect(
      await screen.findByRole("heading", { level: 1, name: "问题：消息积压" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Kafka 入门")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /模型：事件流/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "旧讲解" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已有讲解正文")).toBeInTheDocument();
    expect(screen.getByText("之前的问题")).toBeInTheDocument();
    expect(screen.getByText("之前的回答")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "举个例子" })).toBeEnabled();
    expect(screen.getByLabelText("继续追问")).toBeEnabled();
    expect(screen.queryByText("正在加载学习页…")).not.toBeInTheDocument();
  });

  it("streams an explanation, renders sanitized HTML on done, and restores it after remount", async () => {
    const course = makeCourse("course-learn-explain-0001");
    let currentDetail = makeDetailResponse(course);
    const stream = createTestSseStream();
    server.use(
      http.get(detailUrl(course.id), () => HttpResponse.json(currentDetail)),
      http.post(explanationUrl(course.id, "problem"), streamHandler(stream)),
    );
    const raw = "## 实时讲解\n\n**重点**\n\n<img src=x onerror=alert(1)>";
    const liveEvent = makeExplanationActivity(
      "problem",
      raw,
      "event-live-explanation-0001",
    );
    const html = "<h2>实时讲解</h2><p><strong>重点</strong></p>";
    const first = renderApp({ route: learnPath(course.id, "problem") });

    await first.user.click(
      await screen.findByRole("button", { name: "开始讲解" }),
    );
    expect(
      await screen.findByText("正在生成讲解…"),
    ).toBeInTheDocument();

    await emit(stream, "delta", { text: raw });
    const streamingText = await screen.findByText(
      (_content, element) =>
        element?.getAttribute("aria-live") === "polite" &&
        element.textContent?.includes("## 实时讲解") === true,
    );
    expect(streamingText).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: "实时讲解" }),
    ).not.toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(screen.queryByText("正在加载学习页…")).not.toBeInTheDocument();

    currentDetail = makeDetailResponse(course, [liveEvent], {
      [liveEvent.id]: html,
    });
    await emitDone(stream, { event: liveEvent, html });

    expect(
      await screen.findByRole("heading", { level: 2, name: "实时讲解" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已生成")).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toBeEnabled();
    expect(document.querySelector("img")).toBeNull();

    first.unmount();
    renderApp({ route: learnPath(course.id, "problem") });

    expect(
      await screen.findByRole("heading", { level: 2, name: "实时讲解" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toBeEnabled();
  });

  it("cancels an in-flight explanation without adding a record", async () => {
    const course = makeCourse("course-learn-explain-cancel-0001");
    const stream = createTestSseStream();
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
      http.post(explanationUrl(course.id, "problem"), streamHandler(stream)),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });

    await user.click(
      await screen.findByRole("button", { name: "开始讲解" }),
    );
    await screen.findByText("正在生成讲解…");
    await emit(stream, "delta", { text: "半截讲解" });
    expect(await screen.findByText("半截讲解")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "停止生成" }));

    expect(
      await screen.findByText("已取消生成，可以重新开始。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("已生成")).not.toBeInTheDocument();
    expect(screen.queryByText("半截讲解")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重新尝试" }),
    ).toBeInTheDocument();
    stream.close();
  });

  it("shows an explanation error and removes partial streaming text", async () => {
    const course = makeCourse("course-learn-explain-error-0001");
    const stream = createTestSseStream();
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
      http.post(explanationUrl(course.id, "problem"), () => stream.response),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });

    await user.click(
      await screen.findByRole("button", { name: "开始讲解" }),
    );
    await screen.findByText("正在生成讲解…");
    await emit(stream, "delta", { text: "半截讲解" });
    expect(await screen.findByText("半截讲解")).toBeInTheDocument();
    await act(async () => {
      stream.sendEvent("error", {
        code: "model_provider",
        message: "模型服务调用失败",
      });
      stream.close();
    });

    expect(await screen.findByText("讲解生成失败")).toBeInTheDocument();
    expect(screen.getByText("模型服务调用失败")).toBeInTheDocument();
    expect(screen.queryByText("半截讲解")).not.toBeInTheDocument();
    expect(screen.queryByText("已生成")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重新尝试" }),
    ).toBeInTheDocument();
  });

  it("validates and streams a chat answer, then clears the input", async () => {
    const course = makeCourse("course-learn-chat-0001");
    const explanation = makeExplanationActivity(
      "problem",
      "## 已有讲解",
      "event-chat-history-explanation-0001",
    );
    const stream = createTestSseStream();
    let chatBody: unknown;
    let chatRequests = 0;
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(
          makeDetailResponse(course, [explanation], {
            [explanation.id]: "<h2>已有讲解</h2>",
          }),
        ),
      ),
      http.post(chatUrl(course.id), async ({ request }) => {
        chatRequests += 1;
        chatBody = await request.json();
        return stream.response;
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });
    await screen.findByRole("heading", { level: 2, name: "已有讲解" });

    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("问题不能为空")).toBeInTheDocument();
    expect(chatRequests).toBe(0);

    const question = "能再举一个例子吗？";
    await user.type(screen.getByLabelText("继续追问"), question);
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("AI 正在回答…")).toBeInTheDocument();
    await emit(stream, "delta", { text: "这是" });
    expect(await screen.findByText("这是")).toBeInTheDocument();

    const liveEvent = makeChatActivity(
      "problem",
      question,
      "这是更具体的回答",
      "event-live-chat-0001",
    );
    const html = "<p>这是更具体的回答</p>";
    await emitDone(stream, { event: liveEvent, html });

    expect(await screen.findByText("这是更具体的回答")).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toHaveValue("");
    expect(chatRequests).toBe(1);
    expect(chatBody).toEqual({ question, unit: "problem" });
    expect(screen.queryByText("正在加载学习页…")).not.toBeInTheDocument();
    expect(screen.queryByText("AI 正在回答…")).not.toBeInTheDocument();
  });

  it("sends a quick prompt immediately", async () => {
    const course = makeCourse("course-learn-quick-0001");
    const explanation = makeExplanationActivity(
      "problem",
      "## 已有讲解",
      "event-quick-explanation-0001",
    );
    const stream = createTestSseStream();
    let chatBody: unknown;
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(
          makeDetailResponse(course, [explanation], {
            [explanation.id]: "<h2>已有讲解</h2>",
          }),
        ),
      ),
      http.post(chatUrl(course.id), async ({ request }) => {
        chatBody = await request.json();
        return stream.response;
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });
    await screen.findByRole("heading", { level: 2, name: "已有讲解" });

    await user.click(screen.getByRole("button", { name: "举个例子" }));
    expect(await screen.findByText("AI 正在回答…")).toBeInTheDocument();
    await waitFor(() => {
      expect(chatBody).toEqual({
        question: "请举一个具体例子说明这个概念。",
        unit: "problem",
      });
    });

    const liveEvent = makeChatActivity(
      "problem",
      "请举一个具体例子说明这个概念。",
      "例子回答",
      "event-quick-chat-0001",
    );
    await emitDone(stream, {
      event: liveEvent,
      html: "<p>例子回答</p>",
    });
    expect(await screen.findByText("例子回答")).toBeInTheDocument();
  });

  it("cancels a chat answer and keeps the question in the input", async () => {
    const course = makeCourse("course-learn-chat-cancel-0001");
    const explanation = makeExplanationActivity(
      "problem",
      "## 已有讲解",
      "event-chat-cancel-explanation-0001",
    );
    const stream = createTestSseStream();
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(
          makeDetailResponse(course, [explanation], {
            [explanation.id]: "<h2>已有讲解</h2>",
          }),
        ),
      ),
      http.post(chatUrl(course.id), streamHandler(stream)),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });
    await screen.findByRole("heading", { level: 2, name: "已有讲解" });

    const question = "这个问题先取消";
    await user.type(screen.getByLabelText("继续追问"), question);
    await user.click(screen.getByRole("button", { name: "发送" }));
    await screen.findByText("AI 正在回答…");
    await emit(stream, "delta", { text: "部分回答" });
    expect(await screen.findByText("部分回答")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "停止回答" }));

    expect(
      await screen.findByText("已取消当前回答，问题已保留，可以修改或重试。"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toHaveValue(question);
    expect(screen.queryByText("部分回答")).not.toBeInTheDocument();
    expect(
      screen.getByText("还没有追问。可以直接输入问题，或从下面的快捷问题开始。"),
    ).toBeInTheDocument();
    stream.close();
  });

  it("shows a chat error without adding a history entry and keeps the question", async () => {
    const course = makeCourse("course-learn-chat-error-0001");
    const explanation = makeExplanationActivity(
      "problem",
      "## 已有讲解",
      "event-chat-error-explanation-0001",
    );
    const stream = createTestSseStream();
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(
          makeDetailResponse(course, [explanation], {
            [explanation.id]: "<h2>已有讲解</h2>",
          }),
        ),
      ),
      http.post(chatUrl(course.id), streamHandler(stream)),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });
    await screen.findByRole("heading", { level: 2, name: "已有讲解" });

    const question = "这个问题会失败";
    await user.type(screen.getByLabelText("继续追问"), question);
    await user.click(screen.getByRole("button", { name: "发送" }));
    await screen.findByText("AI 正在回答…");
    await emit(stream, "delta", { text: "部分回答" });
    expect(await screen.findByText("部分回答")).toBeInTheDocument();
    await act(async () => {
      stream.sendEvent("error", {
        code: "model_provider",
        message: "模型服务调用失败",
      });
      stream.close();
    });

    expect(await screen.findByText("回答失败")).toBeInTheDocument();
    expect(screen.getByText("模型服务调用失败")).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toHaveValue(question);
    expect(screen.queryByText("部分回答")).not.toBeInTheDocument();
    expect(
      screen.getByText("还没有追问。可以直接输入问题，或从下面的快捷问题开始。"),
    ).toBeInTheDocument();
  });

  it("switches units through the sidebar and keeps the server current unit in sync", async () => {
    const course = makeCourse("course-learn-switch-0001", {
      progress: { currentUnitId: "problem", completedUnits: ["problem"] },
    });
    const problemExplanation = makeExplanationActivity(
      "problem",
      "## 问题讲解",
      "event-switch-problem-0001",
    );
    const modelExplanation = makeExplanationActivity(
      "model",
      "## 模型讲解",
      "event-switch-model-0001",
    );
    const problemChat = makeChatActivity(
      "problem",
      "问题历史",
      "问题回答",
      "event-switch-chat-0001",
    );
    const detail = makeDetailResponse(
      course,
      [problemExplanation, modelExplanation, problemChat],
      {
        [problemExplanation.id]: "<h2>问题讲解</h2>",
        [modelExplanation.id]: "<h2>模型讲解</h2>",
        [problemChat.id]: "<p>问题回答</p>",
      },
    );
    let currentCourse = course;
    const stateBodies: unknown[] = [];
    server.use(
      http.get(detailUrl(course.id), () => HttpResponse.json(detail)),
      http.patch(stateUrl(course.id), async ({ request }) => {
        const body = await request.json();
        stateBodies.push(body);
        currentCourse = {
          ...currentCourse,
          progress: {
            currentUnitId: (body as { currentUnitId: "problem" | "model" }).currentUnitId,
            completedUnits: (body as { completedUnits: string[] }).completedUnits as never,
          },
        };
        return HttpResponse.json({ course: currentCourse });
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });
    await screen.findByText("问题历史");

    await user.click(screen.getByRole("button", { name: /模型：事件流/ }));
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        `/courses/${course.id}/learn?section=model`,
      );
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "模型：事件流" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 2, name: "模型讲解" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("问题历史")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(stateBodies).toEqual([
        { currentUnitId: "model", completedUnits: ["problem"] },
      ]);
    });
  });

  it("keeps an explanation stream alive when switching units and saves it when finished", async () => {
    const course = makeCourse("course-learn-switch-explanation-0001", {
      progress: { currentUnitId: "problem", completedUnits: [] },
    });
    const detail = makeDetailResponse(course);
    const stream = createTestSseStream();
    let aborted = false;
    let currentCourse = course;
    server.use(
      http.get(detailUrl(course.id), () => HttpResponse.json(detail)),
      http.post(explanationUrl(course.id, "problem"), ({ request }) => {
        request.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
      http.patch(stateUrl(course.id), async ({ request }) => {
        const body = (await request.json()) as {
          currentUnitId: UnitKind;
          completedUnits: UnitKind[];
        };
        currentCourse = {
          ...currentCourse,
          progress: {
            currentUnitId: body.currentUnitId,
            completedUnits: body.completedUnits,
          },
        };
        return HttpResponse.json({ course: currentCourse });
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });

    await user.click(
      await screen.findByRole("button", { name: "开始讲解" }),
    );
    await screen.findByText("正在生成讲解…");
    await emit(stream, "delta", { text: "半截讲解" });
    expect(await screen.findByText("半截讲解")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /模型：事件流/ }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "模型：事件流" }),
    ).toBeInTheDocument();
    expect(aborted).toBe(false);
    expect(
      screen.getByText(/「问题：消息积压」的讲解正在后台生成/),
    ).toBeInTheDocument();
    expect(screen.queryByText("半截讲解")).not.toBeInTheDocument();

    const liveEvent = makeExplanationActivity(
      "problem",
      "## 实时讲解\n\n半截讲解",
      "event-switch-explanation-0001",
    );
    await emitDone(stream, {
      event: liveEvent,
      html: "<h2>实时讲解</h2><p>半截讲解</p>",
    });
    await waitFor(() => {
      expect(
        screen.queryByText(/的讲解正在后台生成/),
      ).not.toBeInTheDocument();
    });
    expect(aborted).toBe(false);

    await user.click(
      screen.getByRole("button", { name: /问题：消息积压/ }),
    );
    expect(
      await screen.findByRole("heading", { level: 2, name: "实时讲解" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已生成")).toBeInTheDocument();
  });

  it("shows the same in-progress explanation after switching away and back", async () => {
    const course = makeCourse("course-learn-switch-explanation-0002", {
      progress: { currentUnitId: "problem", completedUnits: [] },
    });
    const detail = makeDetailResponse(course);
    const stream = createTestSseStream();
    let aborted = false;
    let currentCourse = course;
    server.use(
      http.get(detailUrl(course.id), () => HttpResponse.json(detail)),
      http.post(explanationUrl(course.id, "problem"), ({ request }) => {
        request.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
      http.patch(stateUrl(course.id), async ({ request }) => {
        const body = (await request.json()) as {
          currentUnitId: UnitKind;
          completedUnits: UnitKind[];
        };
        currentCourse = {
          ...currentCourse,
          progress: {
            currentUnitId: body.currentUnitId,
            completedUnits: body.completedUnits,
          },
        };
        return HttpResponse.json({ course: currentCourse });
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });

    await user.click(
      await screen.findByRole("button", { name: "开始讲解" }),
    );
    await screen.findByText("正在生成讲解…");
    await emit(stream, "delta", { text: "半截讲解" });
    expect(await screen.findByText("半截讲解")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /模型：事件流/ }));
    await screen.findByRole("heading", { level: 1, name: "模型：事件流" });
    expect(aborted).toBe(false);

    await user.click(
      screen.getByRole("button", { name: /问题：消息积压/ }),
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "问题：消息积压" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("正在生成讲解…")).toBeInTheDocument();
    expect(screen.getByText("半截讲解")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "停止生成" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/的讲解正在后台生成/),
    ).not.toBeInTheDocument();

    const liveEvent = makeExplanationActivity(
      "problem",
      "## 实时讲解\n\n半截讲解",
      "event-switch-explanation-0002",
    );
    await emitDone(stream, {
      event: liveEvent,
      html: "<h2>实时讲解</h2><p>半截讲解</p>",
    });
    expect(
      await screen.findByRole("heading", { level: 2, name: "实时讲解" }),
    ).toBeInTheDocument();
    expect(aborted).toBe(false);
  });

  it("can stop a background explanation from the switch notice", async () => {
    const course = makeCourse("course-learn-switch-explanation-0003", {
      progress: { currentUnitId: "problem", completedUnits: [] },
    });
    const detail = makeDetailResponse(course);
    const stream = createTestSseStream();
    let aborted = false;
    let currentCourse = course;
    server.use(
      http.get(detailUrl(course.id), () => HttpResponse.json(detail)),
      http.post(explanationUrl(course.id, "problem"), ({ request }) => {
        request.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
      http.patch(stateUrl(course.id), async ({ request }) => {
        const body = (await request.json()) as {
          currentUnitId: UnitKind;
          completedUnits: UnitKind[];
        };
        currentCourse = {
          ...currentCourse,
          progress: {
            currentUnitId: body.currentUnitId,
            completedUnits: body.completedUnits,
          },
        };
        return HttpResponse.json({ course: currentCourse });
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });

    await user.click(
      await screen.findByRole("button", { name: "开始讲解" }),
    );
    await screen.findByText("正在生成讲解…");
    await emit(stream, "delta", { text: "半截讲解" });
    await screen.findByText("半截讲解");

    await user.click(screen.getByRole("button", { name: /模型：事件流/ }));
    await screen.findByRole("heading", { level: 1, name: "模型：事件流" });
    await user.click(screen.getByRole("button", { name: "停止生成" }));
    await waitFor(() => {
      expect(aborted).toBe(true);
    });
    await waitFor(() => {
      expect(
        screen.queryByText(/的讲解正在后台生成/),
      ).not.toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: /问题：消息积压/ }),
    );
    expect(
      await screen.findByText("已取消生成，可以重新开始。"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重新尝试" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("半截讲解")).not.toBeInTheDocument();
  });

  it("keeps a streaming chat answer and question when switching units", async () => {
    const course = makeCourse("course-learn-switch-chat-0002", {
      progress: { currentUnitId: "problem", completedUnits: [] },
    });
    const explanation = makeExplanationActivity(
      "problem",
      "## 已有讲解",
      "event-switch-chat-explanation-0002",
    );
    const detail = makeDetailResponse(course, [explanation], {
      [explanation.id]: "<h2>已有讲解</h2>",
    });
    const stream = createTestSseStream();
    let chatBody: unknown;
    let aborted = false;
    let currentCourse = course;
    server.use(
      http.get(detailUrl(course.id), () => HttpResponse.json(detail)),
      http.post(chatUrl(course.id), async ({ request }) => {
        chatBody = await request.json();
        request.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
      http.patch(stateUrl(course.id), async ({ request }) => {
        const body = (await request.json()) as {
          currentUnitId: UnitKind;
          completedUnits: UnitKind[];
        };
        currentCourse = {
          ...currentCourse,
          progress: {
            currentUnitId: body.currentUnitId,
            completedUnits: body.completedUnits,
          },
        };
        return HttpResponse.json({ course: currentCourse });
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });
    await screen.findByRole("heading", { level: 2, name: "已有讲解" });

    const question = "切换单元时回答会丢吗？";
    await user.type(screen.getByLabelText("继续追问"), question);
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("AI 正在回答…")).toBeInTheDocument();
    await emit(stream, "delta", { text: "部分回答" });
    expect(await screen.findByText("部分回答")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /模型：事件流/ }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "模型：事件流" }),
    ).toBeInTheDocument();
    expect(aborted).toBe(false);
    expect(
      screen.getByText(/「问题：消息积压」的追问正在后台回答/),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /问题：消息积压/ }),
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "问题：消息积压" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toHaveValue(question);
    expect(screen.getByLabelText("继续追问")).toBeDisabled();
    expect(screen.getByText("AI 正在回答…")).toBeInTheDocument();
    expect(screen.getByText("部分回答")).toBeInTheDocument();

    const liveEvent = makeChatActivity(
      "problem",
      question,
      "完整回答",
      "event-switch-chat-answer-0001",
    );
    await emitDone(stream, {
      event: liveEvent,
      html: "<p>完整回答</p>",
    });
    expect(await screen.findByText("完整回答")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText("继续追问")).toHaveValue("");
    });
    expect(screen.getByLabelText("继续追问")).toBeEnabled();
    expect(aborted).toBe(false);
    expect(chatBody).toEqual({ question, unit: "problem" });
  });

  it("can stop a background chat answer from the switch notice and restores the question", async () => {
    const course = makeCourse("course-learn-switch-chat-0003", {
      progress: { currentUnitId: "problem", completedUnits: [] },
    });
    const explanation = makeExplanationActivity(
      "problem",
      "## 已有讲解",
      "event-switch-chat-explanation-0003",
    );
    const detail = makeDetailResponse(course, [explanation], {
      [explanation.id]: "<h2>已有讲解</h2>",
    });
    const stream = createTestSseStream();
    let aborted = false;
    let currentCourse = course;
    server.use(
      http.get(detailUrl(course.id), () => HttpResponse.json(detail)),
      http.post(chatUrl(course.id), ({ request }) => {
        request.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            stream.close();
          },
          { once: true },
        );
        return stream.response;
      }),
      http.patch(stateUrl(course.id), async ({ request }) => {
        const body = (await request.json()) as {
          currentUnitId: UnitKind;
          completedUnits: UnitKind[];
        };
        currentCourse = {
          ...currentCourse,
          progress: {
            currentUnitId: body.currentUnitId,
            completedUnits: body.completedUnits,
          },
        };
        return HttpResponse.json({ course: currentCourse });
      }),
    );
    const { user } = renderApp({ route: learnPath(course.id, "problem") });
    await screen.findByRole("heading", { level: 2, name: "已有讲解" });

    const question = "后台停止测试";
    await user.type(screen.getByLabelText("继续追问"), question);
    await user.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByText("AI 正在回答…")).toBeInTheDocument();
    await emit(stream, "delta", { text: "部分回答" });
    await screen.findByText("部分回答");

    await user.click(screen.getByRole("button", { name: /模型：事件流/ }));
    await screen.findByRole("heading", { level: 1, name: "模型：事件流" });
    await user.click(screen.getByRole("button", { name: "停止回答" }));
    await waitFor(() => {
      expect(aborted).toBe(true);
    });
    await waitFor(() => {
      expect(
        screen.queryByText(/的追问正在后台回答/),
      ).not.toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: /问题：消息积压/ }),
    );
    expect(
      await screen.findByText(
        "已取消当前回答，问题已保留，可以修改或重试。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toHaveValue(question);
    expect(screen.queryByText("部分回答")).not.toBeInTheDocument();
    expect(
      screen.getByText("还没有追问。可以直接输入问题，或从下面的快捷问题开始。"),
    ).toBeInTheDocument();
  });

  it("disables chatting until the unit has an explanation", async () => {
    const course = makeCourse("course-learn-no-explanation-0001");
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
    );
    renderApp({ route: learnPath(course.id, "problem") });

    expect(
      await screen.findByRole("button", { name: "开始讲解" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "生成自检" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "跳过自检" }),
    ).toBeEnabled();
    expect(
      screen.getByText("先让当前单元生成讲解，再开始追问。"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("继续追问")).toBeDisabled();
    expect(screen.getByRole("button", { name: "举个例子" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();
  });

  it("falls back to the course's current unit in the URL", async () => {
    const course = makeCourse("course-learn-fallback-0001", {
      progress: { currentUnitId: "model", completedUnits: [] },
    });
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
    );
    renderApp({ route: `/courses/${course.id}/learn` });

    expect(
      await screen.findByRole("heading", { level: 1, name: "模型：事件流" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        `/courses/${course.id}/learn?section=model`,
      );
    });
  });
});
