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
import { screen, within } from "@testing-library/react";
import {
  MODEL_NOT_CONFIGURED_MESSAGE,
  UNIT_KINDS,
} from "../../src/shared/index.js";
import "./setup.js";
import { renderApp } from "./render-app.js";
import {
  makeCourse,
  makeDetailResponse,
  makeListResponse,
} from "./fixtures.js";

const API = "http://localhost:3000";
const MODEL = "demo-model";
const server = setupServer();

function healthHandler(configured = true) {
  return http.get(`${API}/api/health`, () =>
    HttpResponse.json({
      status: "ok",
      configured,
      model: configured ? MODEL : null,
    }),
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
  server.use(
    healthHandler(),
    http.get(`${API}/api/courses`, () =>
      HttpResponse.json(makeListResponse([])),
    ),
  );
});

describe("home page", () => {
  it("shows the model status and empty course state", async () => {
    renderApp();

    expect(await screen.findByText("还没有课程")).toBeInTheDocument();
    expect(await screen.findByText(`模型已就绪 · ${MODEL}`)).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: /模型已就绪 · demo-model.*打开模型设置/,
      }),
    ).toHaveAttribute("href", "/settings");
    expect(
      screen.getByRole("link", { name: /从岗位描述生成学习路线/ }),
    ).toHaveAttribute("href", "/jobs");
  });

  it("lists courses with progress and a continue link", async () => {
    const course = makeCourse("course-list-0001", {
      progress: { currentUnitId: "mechanism", completedUnits: ["problem"] },
    });
    server.use(
      http.get(`${API}/api/courses`, () =>
        HttpResponse.json(makeListResponse([course])),
      ),
    );

    renderApp();

    expect(
      await screen.findByRole("heading", { name: "Kafka 入门" }),
    ).toBeInTheDocument();
    expect(screen.getByText("已完成 1/5")).toBeInTheDocument();
    expect(screen.getByText("当前：机制：分区与持久化")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByRole("link", { name: /继续学习/ })).toHaveAttribute(
      "href",
      `/courses/${course.id}/outline`,
    );
  });

  it("folds courses beyond five and expands and collapses them", async () => {
    const courses = Array.from({ length: 7 }, (_, index) => {
      const base = makeCourse(
        `course-fold-${String(index + 1).padStart(4, "0")}`,
      );
      return {
        ...base,
        technology: `Tech${index + 1}`,
        outline: { ...base.outline, title: `课程 ${index + 1}` },
      };
    });
    server.use(
      http.get(`${API}/api/courses`, () =>
        HttpResponse.json(makeListResponse(courses)),
      ),
    );
    const { user } = renderApp();

    expect(
      await screen.findByRole("heading", { name: "课程 1" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "课程 5" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "课程 6" }),
    ).not.toBeInTheDocument();

    const expand = screen.getByRole("button", { name: "展开全部（共 7 门）" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    await user.click(expand);

    expect(screen.getByRole("heading", { name: "课程 7" })).toBeInTheDocument();
    const collapse = screen.getByRole("button", {
      name: "收起（只显示前 5 门）",
    });
    expect(collapse).toHaveAttribute("aria-expanded", "true");
    await user.click(collapse);

    expect(
      screen.queryByRole("heading", { name: "课程 6" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "展开全部（共 7 门）" }),
    ).toBeInTheDocument();
  });

  it("searches courses by title, technology, or summary", async () => {
    const kafka = makeCourse("course-search-0001");
    const redisBase = makeCourse("course-search-0002");
    const redis = {
      ...redisBase,
      technology: "Redis",
      outline: {
        ...redisBase.outline,
        title: "Redis 入门",
        oneLine: "理解缓存与数据结构。",
      },
    };
    const postgresBase = makeCourse("course-search-0003");
    const postgres = {
      ...postgresBase,
      technology: "PostgreSQL",
      outline: {
        ...postgresBase.outline,
        title: "PostgreSQL 入门",
        oneLine: "关系模型与索引。",
      },
    };
    server.use(
      http.get(`${API}/api/courses`, () =>
        HttpResponse.json(makeListResponse([kafka, redis, postgres])),
      ),
    );
    const { user } = renderApp();

    await screen.findByRole("heading", { name: "Kafka 入门" });
    await user.type(screen.getByLabelText("搜索课程"), "redis");

    expect(
      screen.getByRole("heading", { name: "Redis 入门" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Kafka 入门" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("找到 1 门课程")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("搜索课程"));
    await user.type(screen.getByLabelText("搜索课程"), "索引");

    expect(
      screen.getByRole("heading", { name: "PostgreSQL 入门" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Redis 入门" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "清除筛选" }));

    expect(
      screen.getByRole("heading", { name: "Kafka 入门" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("搜索课程")).toHaveValue("");
  });

  it("filters courses by completion status", async () => {
    const inProgress = makeCourse("course-status-0001", {
      progress: { currentUnitId: "mechanism", completedUnits: ["problem"] },
    });
    const completedBase = makeCourse("course-status-0002", {
      progress: { currentUnitId: "boundary", completedUnits: [...UNIT_KINDS] },
    });
    const completed = {
      ...completedBase,
      technology: "Redis",
      outline: { ...completedBase.outline, title: "Redis 完成课" },
    };
    const notStartedBase = makeCourse("course-status-0003");
    const notStarted = {
      ...notStartedBase,
      technology: "PostgreSQL",
      outline: { ...notStartedBase.outline, title: "PostgreSQL 新课程" },
    };
    server.use(
      http.get(`${API}/api/courses`, () =>
        HttpResponse.json(
          makeListResponse([inProgress, completed, notStarted]),
        ),
      ),
    );
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Kafka 入门" });

    const statusGroup = screen.getByRole("group", {
      name: "按学习状态筛选",
    });
    await user.click(
      within(statusGroup).getByRole("button", { name: "已完成" }),
    );

    expect(
      screen.getByRole("heading", { name: "Redis 完成课" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Kafka 入门" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("找到 1 门课程")).toBeInTheDocument();

    await user.click(
      within(statusGroup).getByRole("button", { name: "进行中" }),
    );

    expect(
      screen.getByRole("heading", { name: "Kafka 入门" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "PostgreSQL 新课程" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Redis 完成课" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("找到 2 门课程")).toBeInTheDocument();

    await user.click(
      within(statusGroup).getByRole("button", { name: "全部" }),
    );
    expect(
      screen.getByRole("heading", { name: "Redis 完成课" }),
    ).toBeInTheDocument();
    expect(
      within(statusGroup).getByRole("button", { name: "全部" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("shows a no-match state and clears filters", async () => {
    server.use(
      http.get(`${API}/api/courses`, () =>
        HttpResponse.json(
          makeListResponse([makeCourse("course-nomatch-0001")]),
        ),
      ),
    );
    const { user } = renderApp();

    await screen.findByRole("heading", { name: "Kafka 入门" });
    await user.type(screen.getByLabelText("搜索课程"), "python");

    expect(
      screen.getByText("没有匹配的课程。试试其他关键词或状态。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Kafka 入门" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "清除筛选" }));

    expect(
      screen.getByRole("heading", { name: "Kafka 入门" }),
    ).toBeInTheDocument();
  });

  it("shows an unconfigured-model notice and disables course creation", async () => {
    server.use(healthHandler(false));

    renderApp();

    expect(await screen.findByText("模型尚未配置")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "配置模型" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(screen.getByRole("button", { name: /生成课程大纲/ })).toBeDisabled();
    expect(screen.getByText("模型配置完成后才能生成大纲。")).toBeInTheDocument();
  });

  it("shows local form validation errors without posting", async () => {
    const { user } = renderApp();
    await screen.findByText(`模型已就绪 · ${MODEL}`);

    await user.click(screen.getByRole("button", { name: /生成课程大纲/ }));

    expect(await screen.findByText("技术名不能为空")).toBeInTheDocument();
  });

  it("retries the course list after a loading failure", async () => {
    const course = makeCourse("course-retry-0001");
    let attempts = 0;
    server.use(
      http.get(`${API}/api/courses`, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(
            { error: { code: "internal_error", message: "服务器内部错误" } },
            { status: 500 },
          );
        }
        return HttpResponse.json(makeListResponse([course]));
      }),
    );
    const { user } = renderApp();

    expect(await screen.findByText("课程列表加载失败")).toBeInTheDocument();
    expect(screen.getByText("服务器内部错误")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(
      await screen.findByRole("heading", { name: "Kafka 入门" }),
    ).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("rejects a response that fails the Zod contract and can retry", async () => {
    let attempts = 0;
    server.use(
      http.get(`${API}/api/courses`, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json({ courses: "broken", warnings: [] });
        }
        return HttpResponse.json(makeListResponse([]));
      }),
    );
    const { user } = renderApp();

    expect(await screen.findByText("课程列表加载失败")).toBeInTheDocument();
    expect(screen.getByText("服务器返回数据格式不正确")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByText("还没有课程")).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("can retry the model status query", async () => {
    let attempts = 0;
    server.use(
      http.get(`${API}/api/health`, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(
            { error: { code: "internal_error", message: "服务器内部错误" } },
            { status: 500 },
          );
        }
        return HttpResponse.json({
          status: "ok",
          configured: true,
          model: MODEL,
        });
      }),
    );
    const { user } = renderApp();

    expect(await screen.findByText("无法读取模型状态")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByText(`模型已就绪 · ${MODEL}`)).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("navigates to the course page after a successful creation", async () => {
    const course = makeCourse("course-created-0001");
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/api/courses`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ course }, { status: 201 });
      }),
      http.get(`${API}/api/courses/${course.id}`, () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
    );
    const { user } = renderApp();
    await screen.findByText(`模型已就绪 · ${MODEL}`);

    await user.type(screen.getByLabelText("技术名"), "Kafka");
    await user.selectOptions(screen.getByLabelText("当前基础"), "basics");
    await user.type(screen.getByLabelText("学习目标"), "想判断何时使用");
    await user.click(screen.getByRole("button", { name: /生成课程大纲/ }));

    expect(await screen.findByText("课程创建成功")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Kafka 入门" }),
    ).toBeInTheDocument();
    expect(bodies).toEqual([
      {
        technology: "Kafka",
        profile: { level: "basics", goal: "想判断何时使用" },
      },
    ]);
  });

  it("shows a server error on the creation form", async () => {
    server.use(
      http.post(`${API}/api/courses`, () =>
        HttpResponse.json(
          {
            error: {
              code: "model_not_configured",
              message: MODEL_NOT_CONFIGURED_MESSAGE,
            },
          },
          { status: 503 },
        ),
      ),
    );
    const { user } = renderApp();
    await screen.findByText(`模型已就绪 · ${MODEL}`);

    await user.type(screen.getByLabelText("技术名"), "Kafka");
    await user.click(screen.getByRole("button", { name: /生成课程大纲/ }));

    expect(await screen.findByText("课程创建失败")).toBeInTheDocument();
    expect(screen.getByText(MODEL_NOT_CONFIGURED_MESSAGE)).toBeInTheDocument();
  });

  it("confirms and performs course deletion", async () => {
    const course = makeCourse("course-delete-0001");
    let deleted = false;
    server.use(
      http.get(`${API}/api/courses`, () =>
        HttpResponse.json(makeListResponse(deleted ? [] : [course])),
      ),
      http.delete(`${API}/api/courses/${course.id}`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = renderApp();
    await screen.findByRole("heading", { name: "Kafka 入门" });

    await user.click(screen.getByRole("button", { name: "删除" }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("删除《Kafka 入门》？"),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "确认删除" }),
    );

    expect(await screen.findByText("还没有课程")).toBeInTheDocument();
    expect(deleted).toBe(true);
  });

  it("renders a not-found page for an unknown route", async () => {
    renderApp({ route: "/missing-page" });

    expect(
      await screen.findByRole("heading", { name: "页面不存在" }),
    ).toBeInTheDocument();
  });

  it("does not reserve example pages", async () => {
    renderApp({ route: "/courses/demo/examples" });

    expect(
      await screen.findByRole("heading", { name: "页面不存在" }),
    ).toBeInTheDocument();
  });
});
