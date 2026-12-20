import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createFileModelSettingsStore,
  type StoredModelSettings,
} from "../../src/server/settings/index.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "tech-tutor-model-settings-"));
  tempDirs.push(dir);
  return dir;
}

function stored(overrides: Partial<StoredModelSettings> = {}): StoredModelSettings {
  return {
    schemaVersion: 1,
    baseUrl: "https://api.example.com/v1",
    model: "demo-model",
    apiKey: "secret-key",
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("FileModelSettingsStore", () => {
  it("returns missing when no settings file exists", async () => {
    const dataDir = await makeTempDir();
    const store = createFileModelSettingsStore(dataDir);

    expect(await store.read()).toEqual({ kind: "missing" });
  });

  it("writes and reads settings with a private file", async () => {
    const dataDir = await makeTempDir();
    const store = createFileModelSettingsStore(dataDir);

    await store.write(stored());

    expect(await store.read()).toEqual({ kind: "valid", settings: stored() });
    const raw = await readFile(path.join(dataDir, "model-settings.json"), "utf8");
    expect(raw).toContain("secret-key");
    if (process.platform !== "win32") {
      const file = await stat(path.join(dataDir, "model-settings.json"));
      expect(file.mode & 0o777).toBe(0o600);
    }
  });

  it("reports malformed and schema-invalid files as invalid", async () => {
    const dataDir = await makeTempDir();
    const store = createFileModelSettingsStore(dataDir);
    const filePath = path.join(dataDir, "model-settings.json");

    await writeFile(filePath, "{not-json", "utf8");
    expect(await store.read()).toEqual({ kind: "invalid" });

    await writeFile(
      filePath,
      JSON.stringify({ ...stored(), baseUrl: "file:///tmp/model" }),
      "utf8",
    );
    expect(await store.read()).toEqual({ kind: "invalid" });
  });

  it("deletes the stored settings", async () => {
    const dataDir = await makeTempDir();
    const store = createFileModelSettingsStore(dataDir);
    await store.write(stored());

    await store.delete();

    expect(await store.read()).toEqual({ kind: "missing" });
    expect(await store.delete()).toBeUndefined();
  });

  it("serializes concurrent writes without leaving partial files", async () => {
    const dataDir = await makeTempDir();
    const store = createFileModelSettingsStore(dataDir);
    const first = stored({ model: "first-model" });
    const second = stored({ model: "second-model" });

    await Promise.all([store.write(first), store.write(second)]);

    const result = await store.read();
    expect(result.kind).toBe("valid");
    if (result.kind === "valid") {
      expect([first.model, second.model]).toContain(result.settings.model);
    }
    const files = await readdir(dataDir);
    expect(files).toEqual(["model-settings.json"]);
  });
});
