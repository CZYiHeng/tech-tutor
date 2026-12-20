import { describe, expect, it } from "vitest";
import {
  modelBaseUrlSchema,
  modelSettingsUpdateSchema,
  modelSettingsViewSchema,
  normalizeModelBaseUrl,
} from "../../src/shared/index.js";

describe("model settings contracts", () => {
  it("normalizes supported base URLs", () => {
    expect(normalizeModelBaseUrl("  https://api.example.com/v1/  ")).toBe(
      "https://api.example.com/v1",
    );
    expect(normalizeModelBaseUrl("https://api.example.com/")).toBe(
      "https://api.example.com",
    );
    expect(normalizeModelBaseUrl("http://localhost:11434/v1")).toBe(
      "http://localhost:11434/v1",
    );
    expect(modelBaseUrlSchema.parse("https://api.example.com/v1///")).toBe(
      "https://api.example.com/v1",
    );
  });

  it("rejects unsupported protocols and URL credentials or parameters", () => {
    for (const value of [
      "ftp://api.example.com/v1",
      "file:///tmp/model",
      "https://user:password@api.example.com/v1",
      "https://api.example.com/v1?token=x",
      "https://api.example.com/v1#fragment",
      "not-a-url",
    ]) {
      expect(normalizeModelBaseUrl(value)).toBeNull();
    }
    expect(modelBaseUrlSchema.safeParse("ftp://api.example.com").success).toBe(
      false,
    );
  });

  it("keeps omitted, cleared, and replaced API keys distinct", () => {
    const base = {
      baseUrl: "https://api.example.com/v1",
      model: "demo-model",
    };
    expect(modelSettingsUpdateSchema.parse(base).apiKey).toBeUndefined();
    expect(
      modelSettingsUpdateSchema.parse({ ...base, apiKey: null }).apiKey,
    ).toBeNull();
    expect(
      modelSettingsUpdateSchema.parse({ ...base, apiKey: "secret" }).apiKey,
    ).toBe("secret");
    expect(
      modelSettingsUpdateSchema.safeParse({ ...base, apiKey: "" }).success,
    ).toBe(false);
  });

  it("requires both address and model when configured", () => {
    const base = {
      configured: true,
      baseUrl: "https://api.example.com/v1",
      model: "demo-model",
      hasApiKey: false,
      source: "ui" as const,
      hasSavedConfig: true,
      warning: null,
    };
    expect(modelSettingsViewSchema.safeParse(base).success).toBe(true);
    expect(
      modelSettingsViewSchema.safeParse({ ...base, model: null }).success,
    ).toBe(false);
  });
});
