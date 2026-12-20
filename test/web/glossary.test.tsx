// @vitest-environment jsdom

import { StrictMode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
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
import { render, screen, waitFor, within } from "@testing-library/react";
import type {
  ClientLearningEvent,
  GlossaryTerm,
} from "../../src/shared/index.js";
import { App } from "../../src/web/App.js";
import { createQueryClient } from "../../src/web/lib/query-client.js";
import "./setup.js";
import { renderApp } from "./render-app.js";
import {
  makeCourse,
  makeDetailResponse,
  makeGlossaryActivity,
} from "./fixtures.js";

const API = "http://localhost:3000";
const COURSE_ID = "course-glossary-web-0001";
const server = setupServer();

const mutexTerm: GlossaryTerm = {
  term: "std::mutex",
  definition: "互斥量，用来保护临界区。",
  role: "让同一时刻只有一个线程进入被保护的代码。",
  problem: "避免多个线程无同步地修改共享数据。",
};

const raiiTerm: GlossaryTerm = {
  term: "RAII",
  definition: "资源获取即初始化。",
  role: "让资源随对象生命周期自动释放。",
  problem: "避免异常路径或提前返回时忘记释放资源。",
};

const conditionVariableTerm: GlossaryTerm = {
  term: "std::condition_variable",
  definition: "让线程等待某个条件成立的通知工具。",
  role: "在条件不成立时睡眠，并在条件可能变化时被唤醒。",
  problem: "避免忙等并协调线程先后。",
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

function detailUrl(): string {
  return `${API}/api/courses/${COURSE_ID}`;
}

function glossaryUrl(): string {
  return `${API}/api/courses/${COURSE_ID}/glossary`;
}

function detailHandler(activities: ClientLearningEvent[]) {
  return http.get(detailUrl(), () =>
    HttpResponse.json(
      makeDetailResponse(makeCourse(COURSE_ID), activities),
    ),
  );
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

describe("glossary page", () => {
  it("auto-syncs on open and shows the existing glossary", async () => {
    const existing = makeGlossaryActivity(
      "event-glossary-web-0001",
      [mutexTerm, raiiTerm],
    );
    let postCalls = 0;
    let putCalls = 0;
    server.use(
      detailHandler([existing]),
      http.post(glossaryUrl(), () => {
        postCalls += 1;
        return HttpResponse.json({ event: existing });
      }),
      http.put(glossaryUrl(), () => {
        putCalls += 1;
        return HttpResponse.json(
          { error: { code: "unexpected", message: "不应调用" } },
          { status: 500 },
        );
      }),
    );

    renderApp({ route: `/courses/${COURSE_ID}/glossary` });

    expect(
      await screen.findByRole("heading", { name: "关键词表" }),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "课程关键词表" });
    expect(
      within(table).getByRole("columnheader", { name: "核心术语" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "概念释义" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "主要作用" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "解决的问题" }),
    ).toBeInTheDocument();
    expect(within(table).getByText("std::mutex")).toBeInTheDocument();
    expect(within(table).getByText("RAII")).toBeInTheDocument();
    await waitFor(() => expect(postCalls).toBe(1));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "重新生成" })).toBeEnabled(),
    );
    expect(putCalls).toBe(0);
    expect(
      screen.queryByRole("button", { name: "生成关键词表" }),
    ).not.toBeInTheDocument();
  });

  it("generates automatically when no glossary exists and updates the cache", async () => {
    const generated = makeGlossaryActivity("event-glossary-web-generated", [
      mutexTerm,
      conditionVariableTerm,
    ]);
    let postCalls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      detailHandler([]),
      http.post(glossaryUrl(), async () => {
        postCalls += 1;
        await gate;
        return HttpResponse.json({ event: generated }, { status: 201 });
      }),
    );

    renderApp({ route: `/courses/${COURSE_ID}/glossary` });

    expect(
      await screen.findByText("正在整理关键词表…"),
    ).toBeInTheDocument();
    await waitFor(() => expect(postCalls).toBe(1));
    expect(
      screen.queryByRole("button", { name: "生成关键词表" }),
    ).not.toBeInTheDocument();

    release();
    expect(
      await screen.findByText("std::condition_variable"),
    ).toBeInTheDocument();
    expect(postCalls).toBe(1);
  });

  it("auto-refreshes when the server returns a newer glossary", async () => {
    const oldGlossary = makeGlossaryActivity("event-glossary-web-old", [
      raiiTerm,
    ]);
    const newGlossary = makeGlossaryActivity("event-glossary-web-new", [
      conditionVariableTerm,
    ]);
    let postCalls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      detailHandler([oldGlossary]),
      http.post(glossaryUrl(), async () => {
        postCalls += 1;
        await gate;
        return HttpResponse.json({ event: newGlossary });
      }),
    );

    renderApp({ route: `/courses/${COURSE_ID}/glossary` });
    expect(await screen.findByText("RAII")).toBeInTheDocument();
    await waitFor(() => expect(postCalls).toBe(1));

    release();
    expect(
      await screen.findByText("std::condition_variable"),
    ).toBeInTheDocument();
    expect(screen.queryByText("RAII")).not.toBeInTheDocument();
  });

  it("regenerates with PUT and replaces the displayed glossary", async () => {
    const oldGlossary = makeGlossaryActivity("event-glossary-web-old", [
      raiiTerm,
    ]);
    const newGlossary = makeGlossaryActivity("event-glossary-web-new", [
      conditionVariableTerm,
    ]);
    let postCalls = 0;
    let putCalls = 0;
    server.use(
      detailHandler([oldGlossary]),
      http.post(glossaryUrl(), () => {
        postCalls += 1;
        return HttpResponse.json({ event: oldGlossary });
      }),
      http.put(glossaryUrl(), () => {
        putCalls += 1;
        return HttpResponse.json({ event: newGlossary });
      }),
    );

    const { user } = renderApp({ route: `/courses/${COURSE_ID}/glossary` });
    expect(await screen.findByText("RAII")).toBeInTheDocument();
    await waitFor(() => expect(postCalls).toBe(1));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "重新生成" })).toBeEnabled(),
    );

    await user.click(screen.getByRole("button", { name: "重新生成" }));

    expect(
      await screen.findByText("std::condition_variable"),
    ).toBeInTheDocument();
    expect(screen.queryByText("RAII")).not.toBeInTheDocument();
    expect(putCalls).toBe(1);
  });

  it("keeps the existing glossary when regeneration fails", async () => {
    const oldGlossary = makeGlossaryActivity("event-glossary-web-old", [
      mutexTerm,
      raiiTerm,
    ]);
    let postCalls = 0;
    server.use(
      detailHandler([oldGlossary]),
      http.post(glossaryUrl(), () => {
        postCalls += 1;
        return HttpResponse.json({ event: oldGlossary });
      }),
      http.put(glossaryUrl(), () =>
        HttpResponse.json(
          {
            error: {
              code: "model_invalid_response",
              message: "模型返回的关键词表不符合要求。",
            },
          },
          { status: 502 },
        ),
      ),
    );

    const { user } = renderApp({ route: `/courses/${COURSE_ID}/glossary` });
    expect(await screen.findByText("RAII")).toBeInTheDocument();
    await waitFor(() => expect(postCalls).toBe(1));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "重新生成" })).toBeEnabled(),
    );

    await user.click(screen.getByRole("button", { name: "重新生成" }));

    expect(
      await screen.findByText("关键词表生成失败"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("模型返回的关键词表不符合要求。"),
    ).toBeInTheDocument();
    expect(screen.getByText("RAII")).toBeInTheDocument();
    expect(screen.getByText("std::mutex")).toBeInTheDocument();
  });

  it("shows auto-sync errors and retries without a generate button", async () => {
    const generated = makeGlossaryActivity("event-glossary-web-retry", [
      conditionVariableTerm,
    ]);
    let postCalls = 0;
    server.use(
      detailHandler([]),
      http.post(glossaryUrl(), () => {
        postCalls += 1;
        if (postCalls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "model_provider",
                message: "模型服务暂时不可用",
              },
            },
            { status: 502 },
          );
        }
        return HttpResponse.json({ event: generated }, { status: 201 });
      }),
    );

    const { user } = renderApp({ route: `/courses/${COURSE_ID}/glossary` });

    expect(
      await screen.findByText("关键词表生成失败"),
    ).toBeInTheDocument();
    expect(screen.getByText("模型服务暂时不可用")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "生成关键词表" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(
      await screen.findByText("std::condition_variable"),
    ).toBeInTheDocument();
    expect(postCalls).toBe(2);
  });

  it("auto-syncs only once in StrictMode", async () => {
    const existing = makeGlossaryActivity("event-glossary-web-0001", [
      raiiTerm,
    ]);
    let postCalls = 0;
    server.use(
      detailHandler([existing]),
      http.post(glossaryUrl(), () => {
        postCalls += 1;
        return HttpResponse.json({ event: existing });
      }),
    );

    renderStrict(`/courses/${COURSE_ID}/glossary`);

    expect(await screen.findByText("RAII")).toBeInTheDocument();
    await waitFor(() => expect(postCalls).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(postCalls).toBe(1);
  });

  it("shows the course error when the course cannot be loaded", async () => {
    server.use(
      http.get(detailUrl(), () =>
        HttpResponse.json(
          {
            error: { code: "course_not_found", message: "课程不存在" },
          },
          { status: 404 },
        ),
      ),
    );

    renderApp({ route: `/courses/${COURSE_ID}/glossary` });

    expect(
      await screen.findByRole("heading", { name: "课程不存在" }),
    ).toBeInTheDocument();
  });

  it("links to the glossary from the learning sidebar", async () => {
    server.use(detailHandler([]));

    renderApp({ route: `/courses/${COURSE_ID}/learn?section=problem` });

    expect(
      await screen.findByRole("link", { name: "查看关键词表" }),
    ).toHaveAttribute("href", `/courses/${COURSE_ID}/glossary`);
  });
});
