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
  makeGlossaryActivity,
  makeListResponse,
} from "./fixtures.js";
import { renderApp } from "./render-app.js";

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

function outlineUrl(id: string): string {
  return `${API}/api/courses/${id}/outline`;
}

function detailUrl(id: string): string {
  return `${API}/api/courses/${id}`;
}

function outlinePath(id: string): string {
  return `/courses/${id}/outline`;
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

describe("course outline page", () => {
  it("shows a loading state while the course detail is pending", async () => {
    const course = makeCourse("course-outline-loading-0001");
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(detailUrl(course.id), async () => {
        await gate;
        return HttpResponse.json(makeDetailResponse(course));
      }),
    );

    renderApp({ route: outlinePath(course.id) });

    expect(await screen.findByRole("status")).toHaveTextContent(
      "正在加载课程大纲…",
    );
    release?.();
    expect(
      await screen.findByLabelText("第 1 单元标题"),
    ).toHaveValue(course.outline.sections[0]?.title);
  });

  it("displays the course scope, assumptions, confidence, and five editable units", async () => {
    const course = makeCourse("course-outline-edit-0001");
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
    );

    renderApp({ route: outlinePath(course.id) });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Kafka 入门" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Apache Kafka（分布式事件流平台）"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("点对点消息与事件流的基本概念。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("学习者了解消息队列的基本概念。"),
    ).toBeInTheDocument();
    expect(screen.getByText("可信度（模型自评）")).toBeInTheDocument();
    expect(screen.getByText(/能判断项目里何时该用/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "五单元大纲" })).toBeInTheDocument();

    for (const [index, section] of course.outline.sections.entries()) {
      expect(screen.getByLabelText(`第 ${index + 1} 单元标题`)).toHaveValue(
        section.title,
      );
      expect(screen.getByLabelText(`第 ${index + 1} 单元重点`)).toHaveValue(
        section.focus,
      );
    }
    expect(screen.getByRole("button", { name: "保存大纲" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "开始学习" })).toBeInTheDocument();
  });

  it("shows validation errors and does not submit invalid edits", async () => {
    const course = makeCourse("course-outline-invalid-0001");
    let patchCalls = 0;
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
      http.patch(outlineUrl(course.id), () => {
        patchCalls += 1;
        return HttpResponse.json({ course });
      }),
    );
    const { user } = renderApp({ route: outlinePath(course.id) });
    await screen.findByLabelText("第 1 单元标题");

    await user.clear(screen.getByLabelText("第 1 单元标题"));
    await user.clear(screen.getByLabelText("第 1 单元重点"));
    await user.click(screen.getByRole("button", { name: "保存大纲" }));

    expect(await screen.findByText("单元标题不能为空")).toBeInTheDocument();
    expect(screen.getByText("单元重点不能为空")).toBeInTheDocument();
    expect(patchCalls).toBe(0);
  });

  it("saves title/focus edits and reloads the persisted outline", async () => {
    let current = makeCourse("course-outline-save-0001");
    let savedBody: unknown;
    server.use(
      http.get(detailUrl(current.id), () =>
        HttpResponse.json(makeDetailResponse(current)),
      ),
      http.patch(outlineUrl(current.id), async ({ request }) => {
        savedBody = await request.json();
        const sections = (savedBody as {
          sections: Array<{ kind: string; title: string; focus: string }>;
        }).sections;
        current = {
          ...current,
          outline: { ...current.outline, sections },
          updatedAt: "2026-12-16T00:00:00.000Z",
        };
        return HttpResponse.json({ course: current });
      }),
    );
    const first = renderApp({ route: outlinePath(current.id) });
    await screen.findByLabelText("第 1 单元标题");

    await first.user.clear(screen.getByLabelText("第 1 单元标题"));
    await first.user.type(
      screen.getByLabelText("第 1 单元标题"),
      "新的问题单元标题",
    );
    await first.user.clear(screen.getByLabelText("第 2 单元重点"));
    await first.user.type(
      screen.getByLabelText("第 2 单元重点"),
      "新的模型重点",
    );
    await first.user.click(screen.getByRole("button", { name: "保存大纲" }));

    expect(await screen.findByText("已保存")).toBeInTheDocument();
    expect(current.outline.sections[0]?.title).toBe("新的问题单元标题");
    expect(current.outline.sections[1]?.focus).toBe("新的模型重点");
    const saved = savedBody as {
      sections: Array<{ kind: string; title: string; focus: string }>;
    };
    expect(saved.sections).toHaveLength(5);
    expect(saved.sections[0]).toMatchObject({
      kind: "problem",
      title: "新的问题单元标题",
    });
    expect(saved.sections[1]).toMatchObject({
      kind: "model",
      focus: "新的模型重点",
    });

    first.unmount();
    renderApp({ route: outlinePath(current.id) });

    expect(await screen.findByLabelText("第 1 单元标题")).toHaveValue(
      "新的问题单元标题",
    );
    expect(screen.getByLabelText("第 2 单元重点")).toHaveValue("新的模型重点");
  });

  it("shows the server's refusal without discarding edits", async () => {
    const course = makeCourse("course-outline-locked-0001");
    let patchCalls = 0;
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
      http.patch(outlineUrl(course.id), () => {
        patchCalls += 1;
        return HttpResponse.json(
          {
            error: {
              code: "outline_locked",
              message: "课程已有学习内容，不能再修改大纲",
            },
          },
          { status: 409 },
        );
      }),
    );
    const { user } = renderApp({ route: outlinePath(course.id) });
    await screen.findByLabelText("第 1 单元标题");

    await user.clear(screen.getByLabelText("第 1 单元标题"));
    await user.type(screen.getByLabelText("第 1 单元标题"), "临时修改");
    await user.click(screen.getByRole("button", { name: "保存大纲" }));

    expect(await screen.findByText("保存失败")).toBeInTheDocument();
    expect(
      screen.getByText("课程已有学习内容，不能再修改大纲"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("第 1 单元标题")).toHaveValue("临时修改");
    expect(patchCalls).toBe(1);
  });

  it("shows a read-only outline when learning content already exists", async () => {
    const course = makeCourse("course-outline-readonly-0001");
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(
          makeDetailResponse(course, [makeExplanationActivity("problem")]),
        ),
      ),
    );
    const { user } = renderApp({ route: outlinePath(course.id) });

    expect(
      await screen.findByText("课程已有学习记录，大纲不能再修改。你仍然可以查看这条学习路线。"),
    ).toBeInTheDocument();
    expect(screen.getByText("只读")).toBeInTheDocument();
    expect(screen.queryByLabelText("第 1 单元标题")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "保存大纲" })).not.toBeInTheDocument();
    for (const section of course.outline.sections) {
      expect(screen.getByText(section.title)).toBeInTheDocument();
      expect(screen.getByText(section.focus)).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: /继续学习/ })).toHaveAttribute(
      "href",
      `/courses/${course.id}/learn?section=problem`,
    );

    await user.click(screen.getByRole("link", { name: /继续学习/ }));

    expect(await screen.findByTestId("location")).toHaveTextContent(
      `/courses/${course.id}/learn?section=problem`,
    );
  });

  it("keeps the outline editable when only a glossary exists", async () => {
    const course = makeCourse("course-outline-glossary-0001");
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(
          makeDetailResponse(course, [
            makeGlossaryActivity("event-glossary-outline-0001"),
          ]),
        ),
      ),
    );
    renderApp({ route: outlinePath(course.id) });

    expect(await screen.findByLabelText("第 1 单元标题")).toBeInTheDocument();
    expect(screen.queryByText("只读")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存大纲" })).toBeInTheDocument();
  });

  it("starts learning at the course's current unit", async () => {
    const course = makeCourse("course-outline-start-0001", {
      progress: { currentUnitId: "mechanism", completedUnits: [] },
    });
    let patchCalls = 0;
    server.use(
      http.get(detailUrl(course.id), () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
      http.patch(outlineUrl(course.id), () => {
        patchCalls += 1;
        return HttpResponse.json({ course });
      }),
    );
    const { user } = renderApp({ route: outlinePath(course.id) });
    await screen.findByLabelText("第 1 单元标题");

    await user.click(screen.getByRole("button", { name: "开始学习" }));

    expect(await screen.findByTestId("location")).toHaveTextContent(
      `/courses/${course.id}/learn?section=mechanism`,
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "机制：分区与持久化",
      }),
    ).toBeInTheDocument();
    expect(patchCalls).toBe(0);
  });

  it("saves edits before starting when the form is dirty", async () => {
    let current = makeCourse("course-outline-save-start-0001");
    let patchCalls = 0;
    server.use(
      http.get(detailUrl(current.id), () =>
        HttpResponse.json(makeDetailResponse(current)),
      ),
      http.patch(outlineUrl(current.id), async ({ request }) => {
        patchCalls += 1;
        const body = (await request.json()) as {
          sections: Array<{ kind: string; title: string; focus: string }>;
        };
        current = {
          ...current,
          outline: { ...current.outline, sections: body.sections },
        };
        return HttpResponse.json({ course: current });
      }),
    );
    const { user } = renderApp({ route: outlinePath(current.id) });
    await screen.findByLabelText("第 1 单元标题");

    await user.clear(screen.getByLabelText("第 1 单元标题"));
    await user.type(screen.getByLabelText("第 1 单元标题"), "保存后再进入");
    await user.click(
      screen.getByRole("button", { name: "保存并开始学习" }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        `/courses/${current.id}/learn?section=problem`,
      );
    });
    expect(patchCalls).toBe(1);
    expect(current.outline.sections[0]?.title).toBe("保存后再进入");
  });
});
