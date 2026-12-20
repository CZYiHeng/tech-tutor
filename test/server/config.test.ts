import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";

describe("loadConfig", () => {
  it("uses defaults when the environment is empty", () => {
    const config = loadConfig({});

    expect(config.port).toBe(4310);
    expect(config.dataDir).toBe("./data");
    expect(config.model).toEqual({
      baseUrl: null,
      apiKey: null,
      model: null,
      configured: false,
    });
  });

  it("treats empty environment values as absent", () => {
    const config = loadConfig({
      TUTOR_BASE_URL: "",
      TUTOR_MODEL: "",
      TUTOR_API_KEY: "",
      TUTOR_PORT: "",
      TUTOR_DATA_DIR: "",
    });

    expect(config.port).toBe(4310);
    expect(config.dataDir).toBe("./data");
    expect(config.model.configured).toBe(false);
  });

  it("requires both a base URL and a model to be configured", () => {
    const withModelOnly = loadConfig({ TUTOR_MODEL: "demo-model" });
    expect(withModelOnly.model.configured).toBe(false);

    const withBaseOnly = loadConfig({ TUTOR_BASE_URL: "https://example.com/v1" });
    expect(withBaseOnly.model.configured).toBe(false);
  });

  it("accepts a configured OpenAI-compatible endpoint", () => {
    const config = loadConfig({
      TUTOR_BASE_URL: "https://api.example.com/v1",
      TUTOR_MODEL: "demo-model",
      TUTOR_API_KEY: "secret-key",
      TUTOR_PORT: "5123",
      TUTOR_DATA_DIR: "custom-data",
    });

    expect(config.port).toBe(5123);
    expect(config.dataDir).toBe("custom-data");
    expect(config.model).toEqual({
      baseUrl: "https://api.example.com/v1",
      apiKey: "secret-key",
      model: "demo-model",
      configured: true,
    });
  });

  it("allows a model without an API key for local providers", () => {
    const config = loadConfig({
      TUTOR_BASE_URL: "http://localhost:11434/v1",
      TUTOR_MODEL: "local-model",
    });

    expect(config.model.apiKey).toBeNull();
    expect(config.model.configured).toBe(true);
  });

  it("rejects an invalid base URL", () => {
    expect(() => loadConfig({ TUTOR_BASE_URL: "not-a-url" })).toThrow(/TUTOR_BASE_URL/);
  });

  it("normalizes the base URL and rejects unsafe URL forms", () => {
    expect(
      loadConfig({ TUTOR_BASE_URL: "https://api.example.com/v1/" }).model.baseUrl,
    ).toBe("https://api.example.com/v1");
    for (const value of [
      "ftp://api.example.com/v1",
      "https://user:password@api.example.com/v1",
      "https://api.example.com/v1?token=value",
    ]) {
      expect(() => loadConfig({ TUTOR_BASE_URL: value })).toThrow(
        /TUTOR_BASE_URL/,
      );
    }
  });

  it("rejects an invalid port", () => {
    expect(() => loadConfig({ TUTOR_PORT: "70000" })).toThrow(/TUTOR_PORT/);
    expect(() => loadConfig({ TUTOR_PORT: "abc" })).toThrow(/TUTOR_PORT/);
  });
});
