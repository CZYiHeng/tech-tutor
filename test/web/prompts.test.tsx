// @vitest-environment jsdom

import { screen, waitFor, within } from "@testing-library/react";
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
  PromptRevision,
  PromptSettingFileDetail,
  PromptSettingResponse,
  PromptSettingSummary,
  PromptSettingsListResponse,
} from "../../src/shared/index.js";
import { renderApp } from "./render-app.js";
import "./setup.js";

const API = "http://localhost:3000";
const PROMPT_PATH = "/api/prompts/example/1";
const DEFAULT_CONTENT = "默认的示例系统提示词。";
const CUSTOM_CONTENT = "自定义的示例系统提示词。";
const FIRST_REVISION_CONTENT = "第一版自定义系统提示词。";
const SECOND_REVISION_CONTENT = "第二版自定义系统提示词。";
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

function summary(
  overrides: Partial<PromptSettingSummary> = {},
): PromptSettingSummary {
  return {
    id: "example",
    version: "1",
    title: "示例学习",
    description: "围绕任务生成对照示例。",
    isCustom: false,
    effectiveVersion: "1",
    revisionCount: 0,
    updatedAt: null,
    files: [{ name: "system.md", isOverridden: false }],
    ...overrides,
  };
}

function listResponse(
  prompts: PromptSettingSummary[],
): PromptSettingsListResponse {
  return { prompts, warning: null };
}

function defaultFiles(): PromptSettingFileDetail[] {
  return [
    {
      name: "system.md",
      content: DEFAULT_CONTENT,
      isOverridden: false,
    },
  ];
}

function revision(
  id: string,
  content: string,
  options: {
    readonly savedAt?: string;
    readonly effectiveVersion?: string;
    readonly isCurrent?: boolean;
  } = {},
): PromptRevision {
  return {
    id,
    savedAt: options.savedAt ?? "2026-12-19T00:00:00.000Z",
    effectiveVersion:
      options.effectiveVersion ?? `1-custom-${"a".repeat(12)}`,
    isCurrent: options.isCurrent ?? false,
    files: [{ name: "system.md", content }],
  };
}

function makeDetail(options: {
  readonly files?: PromptSettingFileDetail[];
  readonly revisions?: PromptRevision[];
  readonly isCustom?: boolean;
  readonly effectiveVersion?: string;
  readonly updatedAt?: string | null;
} = {}): PromptSettingResponse {
  return {
    prompt: {
      id: "example",
      version: "1",
      title: "示例学习",
      description: "围绕任务生成对照示例。",
      isCustom: options.isCustom ?? false,
      effectiveVersion: options.effectiveVersion ?? "1",
      revisionCount: options.revisions?.length ?? 0,
      updatedAt: options.updatedAt ?? null,
      files: options.files ?? defaultFiles(),
      revisions: options.revisions ?? [],
    },
    warning: null,
  };
}

function customDetail(): PromptSettingResponse {
  const current = revision("revision-0001", CUSTOM_CONTENT, {
    isCurrent: true,
    effectiveVersion: "1-custom-bbbbbbbbbbbb",
  });
  return makeDetail({
    isCustom: true,
    effectiveVersion: current.effectiveVersion,
    updatedAt: current.savedAt,
    files: [
      {
        name: "system.md",
        content: CUSTOM_CONTENT,
        isOverridden: true,
      },
    ],
    revisions: [current],
  });
}

function historyDetail(): PromptSettingResponse {
  const older = revision("revision-0001", FIRST_REVISION_CONTENT, {
    savedAt: "2026-12-18T00:00:00.000Z",
    effectiveVersion: "1-custom-aaaaaaaaaaaa",
  });
  const current = revision("revision-0002", SECOND_REVISION_CONTENT, {
    savedAt: "2026-12-19T00:00:00.000Z",
    effectiveVersion: "1-custom-bbbbbbbbbbbb",
    isCurrent: true,
  });
  return makeDetail({
    isCustom: true,
    effectiveVersion: current.effectiveVersion,
    updatedAt: current.savedAt,
    files: [
      {
        name: "system.md",
        content: SECOND_REVISION_CONTENT,
        isOverridden: true,
      },
    ],
    revisions: [current, older],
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

describe("prompt settings pages", () => {
  it("lists prompts from the top navigation entry", async () => {
    server.use(
      http.get(`${API}/api/prompts`, () =>
        HttpResponse.json(
          listResponse([
            summary(),
            summary({
              id: "outline",
              title: "课程大纲",
              description: "生成五单元大纲。",
              files: [
                { name: "repair.md", isOverridden: false },
                { name: "system.md", isOverridden: false },
              ],
            }),
          ]),
        ),
      ),
    );

    renderApp({ route: "/prompts" });

    expect(
      await screen.findByRole("heading", { level: 1, name: "提示词控制" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "提示词" })).toHaveAttribute(
      "href",
      "/prompts",
    );
    expect(await screen.findByText("示例学习")).toBeInTheDocument();
    expect(screen.getByText("课程大纲")).toBeInTheDocument();
    expect(screen.getAllByText("默认")).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "编辑提示词" })[0]).toHaveAttribute(
      "href",
      "/prompts/example/1",
    );
  });

  it("shows the prompt list loading, error, and retry states", async () => {
    let attempts = 0;
    server.use(
      http.get(`${API}/api/prompts`, () => {
        attempts += 1;
        return HttpResponse.json(
          { error: { code: "io_error", message: "文件读写失败" } },
          { status: 500 },
        );
      }),
    );

    renderApp({ route: "/prompts" });

    expect(await screen.findByText("提示词设置读取失败")).toBeInTheDocument();
    expect(screen.getByText("文件读写失败")).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: /重试/ });
    await retry.click();
    await waitFor(() => expect(attempts).toBe(2));
  });

  it("loads a prompt, saves an edited file, and updates the effective version", async () => {
    let requests = 0;
    let body: unknown;
    const updatedContent = "新的自定义示例提示词。";
    const updatedRevision = revision("revision-0001", updatedContent, {
      isCurrent: true,
      effectiveVersion: "1-custom-cccccccccccc",
    });
    const updatedDetail = makeDetail({
      isCustom: true,
      effectiveVersion: updatedRevision.effectiveVersion,
      updatedAt: updatedRevision.savedAt,
      files: [
        {
          name: "system.md",
          content: updatedContent,
          isOverridden: true,
        },
      ],
      revisions: [updatedRevision],
    });

    server.use(
      http.get(`${API}${PROMPT_PATH}`, () =>
        HttpResponse.json(makeDetail()),
      ),
      http.put(`${API}${PROMPT_PATH}`, async ({ request }) => {
        requests += 1;
        body = await request.json();
        return HttpResponse.json(updatedDetail);
      }),
    );
    const { user } = renderApp({ route: "/prompts/example/1" });

    expect(
      await screen.findByRole("heading", { level: 1, name: "示例学习" }),
    ).toBeInTheDocument();
    const textarea = screen.getByLabelText("system.md");
    expect(textarea).toHaveValue(DEFAULT_CONTENT);
    await user.clear(textarea);
    await user.type(textarea, updatedContent);
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    await waitFor(() => expect(requests).toBe(1));
    expect(body).toEqual({ files: { "system.md": updatedContent } });
    expect(
      await screen.findByText("提示词已保存，后续新生成将使用新提示词。"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/生效版本：1-custom-cccccccccccc/).length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText("system.md")).toHaveValue(updatedContent);
  });

  it("resets to the default prompt while keeping history", async () => {
    let deleteCalls = 0;
    const resetDetail = makeDetail({
      revisions: [
        revision("revision-0001", CUSTOM_CONTENT, {
          effectiveVersion: "1-custom-bbbbbbbbbbbb",
        }),
      ],
    });
    server.use(
      http.get(`${API}${PROMPT_PATH}`, () =>
        HttpResponse.json(customDetail()),
      ),
      http.delete(`${API}${PROMPT_PATH}`, () => {
        deleteCalls += 1;
        return HttpResponse.json(resetDetail);
      }),
    );
    const { user } = renderApp({ route: "/prompts/example/1" });

    await screen.findByRole("heading", { level: 1, name: "示例学习" });
    await user.click(screen.getByRole("button", { name: "恢复默认" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("恢复默认提示词？")).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "恢复默认" }),
    );

    await waitFor(() => expect(deleteCalls).toBe(1));
    expect(
      await screen.findByText("已恢复默认提示词；历史版本仍保留，可随时回滚。"),
    ).toBeInTheDocument();
    expect(screen.getByText("使用默认")).toBeInTheDocument();
    expect(screen.getAllByText(/历史版本：1/).length).toBeGreaterThan(0);
  });

  it("previews a history revision and rolls back after confirmation", async () => {
    let rollbackBody: unknown;
    const rolledBackDetail = makeDetail({
      isCustom: true,
      effectiveVersion: "1-custom-aaaaaaaaaaaa",
      updatedAt: "2026-12-18T00:00:00.000Z",
      files: [
        {
          name: "system.md",
          content: FIRST_REVISION_CONTENT,
          isOverridden: true,
        },
      ],
      revisions: historyDetail().prompt.revisions.map((item) => ({
        ...item,
        isCurrent: item.id === "revision-0001",
      })),
    });
    server.use(
      http.get(`${API}${PROMPT_PATH}`, () => HttpResponse.json(historyDetail())),
      http.post(`${API}${PROMPT_PATH}/rollback`, async ({ request }) => {
        rollbackBody = await request.json();
        return HttpResponse.json(rolledBackDetail);
      }),
    );
    const { user } = renderApp({ route: "/prompts/example/1" });

    await screen.findByRole("heading", { level: 1, name: "示例学习" });
    await user.click(screen.getAllByRole("button", { name: "查看内容" })[1]!);
    expect(await screen.findByText(FIRST_REVISION_CONTENT)).toBeInTheDocument();

    await user.click(
      screen.getAllByRole("button", { name: "回滚到此版本" })[1]!,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("回滚到这个历史版本？")).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "确认回滚" }),
    );

    await waitFor(() => expect(rollbackBody).toEqual({ revisionId: "revision-0001" }));
    expect(
      await screen.findByText("已回滚到所选历史版本。"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/生效版本：1-custom-aaaaaaaaaaaa/).length,
    ).toBeGreaterThan(0);
  });

  it("asks before leaving with unsaved edits and then returns to the list", async () => {
    const list = listResponse([summary()]);
    server.use(
      http.get(`${API}${PROMPT_PATH}`, () =>
        HttpResponse.json(makeDetail()),
      ),
      http.get(`${API}/api/prompts`, () => HttpResponse.json(list)),
    );
    const { user } = renderApp({ route: "/prompts/example/1" });

    await screen.findByRole("heading", { level: 1, name: "示例学习" });
    await user.type(screen.getByLabelText("system.md"), " 修改");
    await user.click(screen.getByRole("link", { name: "返回提示词列表" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("放弃未保存的修改？")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "继续编辑" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole("link", { name: "返回提示词列表" }));
    dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "放弃并返回" }),
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "提示词控制" }),
    ).toBeInTheDocument();
  });

  it("shows a not-found state for an unknown prompt", async () => {
    server.use(
      http.get(`${API}${PROMPT_PATH}`, () =>
        HttpResponse.json(
          { error: { code: "prompt_not_found", message: "提示词不存在。" } },
          { status: 404 },
        ),
      ),
    );

    renderApp({ route: "/prompts/example/1" });

    expect(
      await screen.findByRole("heading", { level: 3, name: "提示词不存在" }),
    ).toBeInTheDocument();
    expect(screen.getByText("提示词不存在。")).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "返回提示词列表" })[0],
    ).toHaveAttribute("href", "/prompts");
  });
});
