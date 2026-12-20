import type {
  ActivityRegistry,
  ActivityRegistryEntry,
} from "./ports.js";

/**
 * 最小活动定义注册表。v1 的类型联合仍是事件集合的强类型来源；
 * 这个实现只提供按 type 的查找，不承担校验或插件加载。
 */
export class InMemoryActivityRegistry<
  TDefinition extends ActivityRegistryEntry,
> implements ActivityRegistry<TDefinition>
{
  private readonly definitions = new Map<string, TDefinition>();

  register(definition: TDefinition): void {
    if (this.definitions.has(definition.type)) {
      throw new Error(`活动类型已注册：${definition.type}`);
    }
    this.definitions.set(definition.type, definition);
  }

  get(type: string): TDefinition | undefined {
    return this.definitions.get(type);
  }

  list(): readonly TDefinition[] {
    return [...this.definitions.values()];
  }
}
