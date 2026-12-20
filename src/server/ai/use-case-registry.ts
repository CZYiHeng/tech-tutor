import type { AiUseCase, GenerationMeta } from "../../shared/index.js";
import type { PromptVersionRef } from "./prompt-registry.js";

export interface PromptBackedAiUseCase<TInput, TOutput>
  extends AiUseCase<TInput, TOutput> {
  readonly prompt: PromptVersionRef;
}

export type RegisteredAiUseCase = PromptBackedAiUseCase<unknown, unknown>;

export interface AiUseCaseRegistry {
  register<TInput, TOutput>(useCase: PromptBackedAiUseCase<TInput, TOutput>): void;
  get(id: string, version: string): RegisteredAiUseCase | undefined;
  list(): readonly RegisteredAiUseCase[];
}

export class InMemoryAiUseCaseRegistry implements AiUseCaseRegistry {
  private readonly useCases = new Map<string, RegisteredAiUseCase>();

  register<TInput, TOutput>(useCase: PromptBackedAiUseCase<TInput, TOutput>): void {
    const key = `${useCase.id}@${useCase.version}`;
    if (this.useCases.has(key)) {
      throw new Error(`AI 用例已注册：${key}`);
    }
    this.useCases.set(key, useCase as unknown as RegisteredAiUseCase);
  }

  get(id: string, version: string): RegisteredAiUseCase | undefined {
    return this.useCases.get(`${id}@${version}`);
  }

  list(): readonly RegisteredAiUseCase[] {
    return [...this.useCases.values()];
  }
}

export function createGenerationMeta(
  modelId: string,
  prompt: PromptVersionRef,
): GenerationMeta {
  return {
    model: modelId,
    promptId: prompt.id,
    promptVersion: prompt.version,
  };
}
