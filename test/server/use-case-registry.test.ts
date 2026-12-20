import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  InMemoryAiUseCaseRegistry,
  createGenerationMeta,
  type PromptBackedAiUseCase,
} from "../../src/server/ai/index.js";
import { FakeModelRunner } from "./fake-model-runner.js";

const demoUseCase: PromptBackedAiUseCase<{ topic: string }, { summary: string }> = {
  id: "demo",
  version: "1",
  inputSchema: z.object({ topic: z.string() }),
  outputSchema: z.object({ summary: z.string() }),
  prompt: { id: "demo", version: "1" },
};

describe("AI use-case registry", () => {
  it("registers and retrieves a prompt-backed use case", () => {
    const registry = new InMemoryAiUseCaseRegistry();
    registry.register(demoUseCase);

    const registered = registry.get("demo", "1");
    expect(registered?.id).toBe("demo");
    expect(registered?.prompt).toEqual({ id: "demo", version: "1" });
    expect(registry.list()).toHaveLength(1);
    expect(registry.get("demo", "2")).toBeUndefined();
  });

  it("rejects duplicate use cases", () => {
    const registry = new InMemoryAiUseCaseRegistry();
    registry.register(demoUseCase);
    expect(() => registry.register(demoUseCase)).toThrow(/已注册/);
  });

  it("keeps different versions of the same use case separate", () => {
    const registry = new InMemoryAiUseCaseRegistry();
    const nextVersion: PromptBackedAiUseCase<
      { topic: string },
      { summary: string }
    > = {
      ...demoUseCase,
      version: "2",
      prompt: { id: "demo", version: "2" },
    };

    registry.register(demoUseCase);
    registry.register(nextVersion);

    expect(registry.get("demo", "1")).toBe(demoUseCase);
    expect(registry.get("demo", "2")).toBe(nextVersion);
    expect(registry.list()).toHaveLength(2);
  });

  it("builds generation metadata from the model and prompt version", () => {
    expect(createGenerationMeta("model-x", { id: "demo", version: "1" })).toEqual({
      model: "model-x",
      promptId: "demo",
      promptVersion: "1",
    });
  });
});

describe("FakeModelRunner", () => {
  it("provides deterministic offline generation and streaming", async () => {
    const runner = new FakeModelRunner();
    const messages = [{ role: "user" as const, content: "hello" }];

    expect(await runner.generate(messages)).toBe("fake response");
    const chunks: string[] = [];
    for await (const chunk of runner.stream(messages)) chunks.push(chunk);

    expect(chunks.join("")).toBe("fake response");
    expect(runner.generateCalls).toHaveLength(1);
    expect(runner.streamCalls).toHaveLength(1);
  });
});
