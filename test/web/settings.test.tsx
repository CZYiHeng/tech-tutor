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
import type { ModelSettingsView } from "../../src/shared/index.js";
import "./setup.js";
import { renderApp } from "./render-app.js";

const API = "http://localhost:3000";
const server = setupServer();

const savedSettings: ModelSettingsView = {
  configured: true,
  baseUrl: "https://api.example.com/v1",
  model: "demo-model",
  hasApiKey: true,
  source: "ui",
  hasSavedConfig: true,
  warning: null,
};

const envSettings: ModelSettingsView = {
  configured: true,
  baseUrl: "https://env.example.com/v1",
  model: "env-model",
  hasApiKey: true,
  source: "env",
  hasSavedConfig: false,
  warning: null,
};

function healthHandler(model = "demo-model") {
  return http.get(`${API}/api/health`, () =>
    HttpResponse.json({
      status: "ok",
      configured: true,
      model,
    }),
  );
}

function settingsHandler(settings: ModelSettingsView = savedSettings) {
  return http.get(`${API}/api/model-settings`, () =>
    HttpResponse.json(settings),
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
  server.use(healthHandler(), settingsHandler());
});

async function renderSettings() {
  const result = renderApp({ route: "/settings" });
  await screen.findByRole("heading", { level: 1, name: "模型设置" });
  await screen.findByLabelText("API 地址");
  return result;
}

describe("model settings page", () => {
  it("shows the saved configuration without echoing the API key", async () => {
    await renderSettings();

    expect(screen.getByLabelText("API 地址")).toHaveValue(
      "https://api.example.com/v1",
    );
    expect(screen.getByLabelText("模型 ID")).toHaveValue("demo-model");
    expect(screen.getByLabelText("API Key")).toHaveValue("");
    expect(screen.getByLabelText("API Key")).toHaveAttribute(
      "placeholder",
      "已保存（留空保持不变）",
    );
    expect(screen.getByText("来源：界面配置")).toBeInTheDocument();
    expect(screen.getByText("API Key 已保存")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "测试连接" }),
    ).toBeEnabled();
  });

  it("saves changes, keeps an existing key, and refreshes the model status", async () => {
    let currentModel = "demo-model";
    let putBody: unknown;
    server.use(
      http.get(`${API}/api/health`, () =>
        HttpResponse.json({
          status: "ok",
          configured: true,
          model: currentModel,
        }),
      ),
      http.put(`${API}/api/model-settings`, async ({ request }) => {
        putBody = await request.json();
        currentModel = "new-model";
        return HttpResponse.json({
          ...savedSettings,
          model: "new-model",
        });
      }),
    );
    const { user } = await renderSettings();

    await user.clear(screen.getByLabelText("模型 ID"));
    await user.type(screen.getByLabelText("模型 ID"), "new-model");
    await user.click(screen.getByRole("button", { name: "保存配置" }));

    expect(await screen.findByText("模型设置已保存并立即生效。")).toBeInTheDocument();
    expect(putBody).toEqual({
      baseUrl: "https://api.example.com/v1",
      model: "new-model",
    });
    expect(screen.getByLabelText("模型 ID")).toHaveValue("new-model");
    expect(screen.getByLabelText("API Key")).toHaveValue("");
    expect(await screen.findByText("模型已就绪 · new-model")).toBeInTheDocument();
  });

  it("clears the old key when the address changes", async () => {
    let putBody: unknown;
    server.use(
      http.put(`${API}/api/model-settings`, async ({ request }) => {
        putBody = await request.json();
        return HttpResponse.json({
          ...savedSettings,
          baseUrl: "https://other.example.com/v1",
          hasApiKey: false,
        });
      }),
    );
    const { user } = await renderSettings();

    await user.clear(screen.getByLabelText("API 地址"));
    await user.type(
      screen.getByLabelText("API 地址"),
      "https://other.example.com/v1",
    );
    expect(
      screen.getByText(/API 地址已更换，旧 Key 不会沿用/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "保存配置" }));

    expect(await screen.findByText("模型设置已保存并立即生效。")).toBeInTheDocument();
    expect(putBody).toEqual({
      baseUrl: "https://other.example.com/v1",
      model: "demo-model",
      apiKey: null,
    });
  });

  it("can explicitly clear a saved key", async () => {
    let putBody: unknown;
    server.use(
      http.put(`${API}/api/model-settings`, async ({ request }) => {
        putBody = await request.json();
        return HttpResponse.json({ ...savedSettings, hasApiKey: false });
      }),
    );
    const { user } = await renderSettings();

    await user.click(screen.getByLabelText("清除已保存的 API Key"));
    expect(
      screen.getByText("保存后将清除已保存的 API Key。"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "保存配置" }));

    expect(await screen.findByText("模型设置已保存并立即生效。")).toBeInTheDocument();
    expect(putBody).toEqual({
      baseUrl: "https://api.example.com/v1",
      model: "demo-model",
      apiKey: null,
    });
    expect(
      screen.queryByLabelText("清除已保存的 API Key"),
    ).not.toBeInTheDocument();
  });

  it("accepts a new key, clears the input after saving, and does not echo it", async () => {
    let putBody: unknown;
    server.use(
      http.put(`${API}/api/model-settings`, async ({ request }) => {
        putBody = await request.json();
        return HttpResponse.json({ ...savedSettings, hasApiKey: true });
      }),
    );
    const { user } = await renderSettings();
    const newKey = "new-secret-key";

    await user.type(screen.getByLabelText("API Key"), newKey);
    await user.click(screen.getByRole("button", { name: "保存配置" }));

    expect(await screen.findByText("模型设置已保存并立即生效。")).toBeInTheDocument();
    expect(putBody).toEqual({
      baseUrl: "https://api.example.com/v1",
      model: "demo-model",
      apiKey: newKey,
    });
    expect(screen.getByLabelText("API Key")).toHaveValue("");
    expect(screen.queryByDisplayValue(newKey)).not.toBeInTheDocument();
  });

  it("validates fields locally without sending a request", async () => {
    let putCount = 0;
    server.use(
      http.put(`${API}/api/model-settings`, () => {
        putCount += 1;
        return HttpResponse.json(savedSettings);
      }),
    );
    const { user } = await renderSettings();

    await user.clear(screen.getByLabelText("API 地址"));
    await user.clear(screen.getByLabelText("模型 ID"));
    await user.click(screen.getByRole("button", { name: "保存配置" }));

    expect(await screen.findByText("API 地址不能为空")).toBeInTheDocument();
    expect(await screen.findByText("模型 ID 不能为空")).toBeInTheDocument();
    expect(putCount).toBe(0);
  });

  it("keeps form values when a save fails", async () => {
    server.use(
      http.put(`${API}/api/model-settings`, () =>
        HttpResponse.json(
          { error: { code: "internal_error", message: "写入模型设置失败" } },
          { status: 500 },
        ),
      ),
    );
    const { user } = await renderSettings();

    await user.clear(screen.getByLabelText("模型 ID"));
    await user.type(screen.getByLabelText("模型 ID"), "unsaved-model");
    await user.click(screen.getByRole("button", { name: "保存配置" }));

    expect(await screen.findByText("保存失败")).toBeInTheDocument();
    expect(screen.getByText("写入模型设置失败")).toBeInTheDocument();
    expect(screen.getByLabelText("模型 ID")).toHaveValue("unsaved-model");
  });

  it("tests the saved connection and disables testing while the form is dirty", async () => {
    let testCount = 0;
    server.use(
      http.post(`${API}/api/model-settings/test`, () => {
        testCount += 1;
        return HttpResponse.json({ ok: true });
      }),
    );
    const { user } = await renderSettings();

    await user.click(screen.getByRole("button", { name: "测试连接" }));
    expect(await screen.findByText("连接成功，模型给出了响应。")).toBeInTheDocument();
    expect(testCount).toBe(1);

    await user.type(screen.getByLabelText("模型 ID"), "-draft");
    expect(screen.getByRole("button", { name: "测试连接" })).toBeDisabled();
    expect(
      screen.getByText(/有未保存的修改。请先保存/),
    ).toBeInTheDocument();
  });

  it("shows a connection failure without discarding the configuration", async () => {
    server.use(
      http.post(`${API}/api/model-settings/test`, () =>
        HttpResponse.json(
          { error: { code: "model_auth", message: "模型服务鉴权失败" } },
          { status: 502 },
        ),
      ),
    );
    const { user } = await renderSettings();

    await user.click(screen.getByRole("button", { name: "测试连接" }));
    expect(await screen.findByText("连接测试失败")).toBeInTheDocument();
    expect(screen.getByText("模型服务鉴权失败")).toBeInTheDocument();
    expect(screen.getByText("来源：界面配置")).toBeInTheDocument();
  });

  it("removes the UI configuration only after confirmation", async () => {
    let deleteCount = 0;
    server.use(
      http.delete(`${API}/api/model-settings`, () => {
        deleteCount += 1;
        return HttpResponse.json(envSettings);
      }),
    );
    const { user } = await renderSettings();

    await user.click(screen.getByRole("button", { name: "移除界面配置" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("移除界面模型设置？")).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "确认移除" }),
    );

    expect(
      await screen.findByText("已移除界面配置，当前回退到 .env 配置。"),
    ).toBeInTheDocument();
    expect(deleteCount).toBe(1);
    expect(screen.getByText("来源：.env 配置")).toBeInTheDocument();
    expect(screen.getByLabelText("模型 ID")).toHaveValue("env-model");
    expect(
      screen.queryByRole("button", { name: "移除界面配置" }),
    ).not.toBeInTheDocument();
  });

  it("retries after the settings request fails", async () => {
    let attempts = 0;
    server.use(
      http.get(`${API}/api/model-settings`, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(
            { error: { code: "internal_error", message: "服务器内部错误" } },
            { status: 500 },
          );
        }
        return HttpResponse.json(savedSettings);
      }),
    );
    const { user } = renderApp({ route: "/settings" });

    expect(await screen.findByText("模型设置读取失败")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByLabelText("模型 ID")).toHaveValue("demo-model");
  });
});
