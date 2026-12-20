import { createHash, randomUUID } from "node:crypto";
import {
  MAX_PROMPT_REVISIONS,
  promptRollbackInputSchema,
  promptSettingUpdateSchema,
  type PromptSettingDetail,
  type PromptSettingResponse,
  type PromptSettingsListResponse,
  type PromptRevision,
  type PromptSettingSummary,
  type PromptRollbackInput,
  type PromptSettingUpdate,
} from "../../shared/index.js";
import {
  ACTIVE_PROMPT_CATALOG,
  type PromptCatalogEntry,
} from "../ai/prompt-catalog.js";
import type {
  LoadedPrompt,
  PromptRegistry,
  PromptVersionRef,
} from "../ai/prompt-registry.js";
import type {
  PromptSettingsStore,
  StoredPromptSettings,
} from "../settings/prompt-settings-store.js";
import { ServiceError } from "./errors.js";

const PROMPT_SETTINGS_READ_WARNING =
  "已保存的提示词设置无法读取，当前使用默认提示词；保存一次配置会覆盖该文件。";

interface RevisionState {
  id: string;
  savedAt: string;
  files: Record<string, string>;
}

interface PromptEntryState {
  id: string;
  version: string;
  currentRevisionId: string | null;
  revisions: RevisionState[];
}

export interface PromptSettingsService {
  readonly promptRegistry: PromptRegistry;
  list(): PromptSettingsListResponse;
  get(id: string, version: string): PromptSettingResponse;
  update(
    id: string,
    version: string,
    input: PromptSettingUpdate,
  ): Promise<PromptSettingResponse>;
  reset(id: string, version: string): Promise<PromptSettingResponse>;
  rollback(
    id: string,
    version: string,
    input: PromptRollbackInput,
  ): Promise<PromptSettingResponse>;
}

export interface PromptSettingsServiceOptions {
  readonly baseRegistry: PromptRegistry;
  readonly store: PromptSettingsStore;
  readonly catalog?: readonly PromptCatalogEntry[];
  readonly now?: () => Date;
  readonly newId?: () => string;
}

function promptKey(id: string, version: string): string {
  return `${id}@${version}`;
}

function cloneEntry(entry: PromptEntryState): PromptEntryState {
  return {
    id: entry.id,
    version: entry.version,
    currentRevisionId: entry.currentRevisionId,
    revisions: entry.revisions.map((revision) => ({
      id: revision.id,
      savedAt: revision.savedAt,
      files: { ...revision.files },
    })),
  };
}

function emptyEntry(ref: PromptVersionRef): PromptEntryState {
  return {
    id: ref.id,
    version: ref.version,
    currentRevisionId: null,
    revisions: [],
  };
}

function fileNamesOf(base: LoadedPrompt): string[] {
  return Object.keys(base.files).sort((a, b) => a.localeCompare(b));
}

function mergeFiles(
  base: LoadedPrompt,
  revision: RevisionState | undefined,
): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of fileNamesOf(base)) {
    const baseContent = base.files[name];
    if (baseContent === undefined) continue;
    files[name] = revision?.files[name] ?? baseContent;
  }
  return files;
}

function contentHash(files: Readonly<Record<string, string>>): string {
  const canonical = JSON.stringify(
    Object.entries(files).sort(([a], [b]) => a.localeCompare(b)),
  );
  return createHash("sha256").update(canonical).digest("hex");
}

function effectiveVersionOf(
  baseVersion: string,
  files: Readonly<Record<string, string>>,
): string {
  return `${baseVersion}-custom-${contentHash(files).slice(0, 12)}`;
}

function currentRevisionOf(
  entry: PromptEntryState | undefined,
): RevisionState | undefined {
  if (!entry || entry.currentRevisionId === null) return undefined;
  return entry.revisions.find(
    (revision) => revision.id === entry.currentRevisionId,
  );
}

export async function createPromptSettingsService({
  baseRegistry,
  store,
  catalog = ACTIVE_PROMPT_CATALOG,
  now = () => new Date(),
  newId = () => randomUUID(),
}: PromptSettingsServiceOptions): Promise<PromptSettingsService> {
  const catalogByKey = new Map<string, PromptCatalogEntry>();
  for (const entry of catalog) {
    const key = promptKey(entry.ref.id, entry.ref.version);
    if (catalogByKey.has(key)) {
      throw new Error(`提示词目录存在重复项：${key}`);
    }
    const base = baseRegistry.get(entry.ref);
    if (Object.keys(base.files).length === 0) {
      throw new Error(`提示词目录引用的文件缺失：${key}`);
    }
    catalogByKey.set(key, entry);
  }

  let entries = new Map<string, PromptEntryState>();
  let warning: string | null = null;
  const stored = await store.read();
  if (stored.kind === "valid") {
    for (const prompt of stored.settings.prompts) {
      entries.set(promptKey(prompt.id, prompt.version), cloneEntry(prompt));
    }
  } else if (stored.kind === "invalid") {
    warning = PROMPT_SETTINGS_READ_WARNING;
  }

  let queue: Promise<void> = Promise.resolve();
  function serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function requireCatalogEntry(id: string, version: string): PromptCatalogEntry {
    const entry = catalogByKey.get(promptKey(id, version));
    if (!entry) {
      throw new ServiceError("prompt_not_found", "提示词不存在。");
    }
    return entry;
  }

  function stateFor(entry: PromptCatalogEntry): PromptEntryState | undefined {
    return entries.get(promptKey(entry.ref.id, entry.ref.version));
  }

  function baseFor(entry: PromptCatalogEntry): LoadedPrompt {
    return baseRegistry.get(entry.ref);
  }

  function buildSummary(
    entry: PromptCatalogEntry,
    state: PromptEntryState | undefined,
  ): PromptSettingSummary {
    const base = baseFor(entry);
    const current = currentRevisionOf(state);
    const effective = mergeFiles(base, current);
    return {
      id: base.id,
      version: base.version,
      title: entry.title,
      description: entry.description,
      isCustom: current !== undefined,
      effectiveVersion: current
        ? effectiveVersionOf(base.version, effective)
        : base.version,
      revisionCount: state?.revisions.length ?? 0,
      updatedAt: current?.savedAt ?? null,
      files: fileNamesOf(base).map((name) => ({
        name,
        isOverridden: effective[name] !== base.files[name],
      })),
    };
  }

  function buildRevisions(
    base: LoadedPrompt,
    state: PromptEntryState | undefined,
  ): PromptRevision[] {
    if (!state) return [];
    return [...state.revisions].reverse().map((revision) => {
      const files = mergeFiles(base, revision);
      return {
        id: revision.id,
        savedAt: revision.savedAt,
        effectiveVersion: effectiveVersionOf(base.version, files),
        isCurrent: revision.id === state.currentRevisionId,
        files: fileNamesOf(base).map((name) => ({
          name,
          content: files[name] ?? "",
        })),
      };
    });
  }

  function buildDetail(
    entry: PromptCatalogEntry,
    state: PromptEntryState | undefined,
  ): PromptSettingDetail {
    const base = baseFor(entry);
    const summary = buildSummary(entry, state);
    const current = currentRevisionOf(state);
    const effective = mergeFiles(base, current);
    return {
      ...summary,
      files: fileNamesOf(base).map((name) => ({
        name,
        content: effective[name] ?? "",
        isOverridden: effective[name] !== base.files[name],
      })),
      revisions: buildRevisions(base, state),
    };
  }

  function responseFor(
    entry: PromptCatalogEntry,
    state: PromptEntryState | undefined,
  ): PromptSettingResponse {
    return {
      prompt: buildDetail(entry, state),
      warning,
    };
  }

  async function commit(nextEntries: Map<string, PromptEntryState>): Promise<void> {
    const prompts = [...nextEntries.values()]
      .filter(
        (entry) =>
          entry.revisions.length > 0 || entry.currentRevisionId !== null,
      )
      .sort(
        (a, b) =>
          a.id.localeCompare(b.id) || a.version.localeCompare(b.version),
      )
      .map(cloneEntry);
    const settings: StoredPromptSettings = {
      schemaVersion: 1,
      prompts,
    };
    try {
      await store.write(settings);
    } catch {
      throw new ServiceError(
        "prompt_settings_write_failed",
        "写入提示词设置失败，请检查数据目录权限。",
      );
    }
    entries = new Map(
      prompts.map((prompt) => [
        promptKey(prompt.id, prompt.version),
        cloneEntry(prompt),
      ]),
    );
    warning = null;
  }

  return {
    promptRegistry: {
      get(ref): LoadedPrompt {
        const base = baseRegistry.get(ref);
        const entry = entries.get(promptKey(ref.id, ref.version));
        const revision = currentRevisionOf(entry);
        if (!revision) {
          return {
            ...base,
            source: "builtin",
            effectiveVersion: base.version,
          };
        }
        const files = mergeFiles(base, revision);
        return {
          ...base,
          files: Object.freeze(files),
          source: "custom",
          effectiveVersion: effectiveVersionOf(base.version, files),
        };
      },
      list(): readonly PromptVersionRef[] {
        return baseRegistry.list();
      },
    },

    list() {
      return {
        prompts: catalog.map((entry) =>
          buildSummary(entry, stateFor(entry)),
        ),
        warning,
      };
    },

    get(id, version) {
      const entry = requireCatalogEntry(id, version);
      return responseFor(entry, stateFor(entry));
    },

    async update(id, version, input) {
      const parsed = promptSettingUpdateSchema.parse(input);
      const entry = requireCatalogEntry(id, version);
      const base = baseFor(entry);
      const expectedFiles = fileNamesOf(base);
      const submittedFiles = Object.keys(parsed.files).sort((a, b) =>
        a.localeCompare(b),
      );
      if (
        expectedFiles.length !== submittedFiles.length ||
        expectedFiles.some((name, index) => name !== submittedFiles[index])
      ) {
        throw new ServiceError(
          "prompt_file_set_mismatch",
          "提交的提示词文件与当前版本不匹配。",
        );
      }

      const snapshot: Record<string, string> = {};
      for (const name of expectedFiles) {
        const content = parsed.files[name];
        if (content === undefined) {
          throw new ServiceError(
            "prompt_file_set_mismatch",
            "提交的提示词文件与当前版本不匹配。",
          );
        }
        snapshot[name] = content;
      }
      const equalsDefault = expectedFiles.every(
        (name) => snapshot[name] === base.files[name],
      );

      return serialize(async () => {
        const next = new Map(entries);
        const currentState = next.get(promptKey(id, version));
        const current = currentRevisionOf(currentState);
        const currentEffective = mergeFiles(base, current);

        if (equalsDefault) {
          if (currentState && currentState.currentRevisionId !== null) {
            const updated: PromptEntryState = {
              ...cloneEntry(currentState),
              currentRevisionId: null,
            };
            next.set(promptKey(id, version), updated);
            await commit(next);
            return responseFor(entry, entries.get(promptKey(id, version)));
          }
          return responseFor(entry, currentState);
        }

        const unchanged = expectedFiles.every(
          (name) => currentEffective[name] === snapshot[name],
        );
        if (unchanged) {
          return responseFor(entry, currentState);
        }

        const revision: RevisionState = {
          id: newId(),
          savedAt: now().toISOString(),
          files: snapshot,
        };
        const previous = currentState ?? emptyEntry(entry.ref);
        const revisions = [...previous.revisions, revision].slice(
          -MAX_PROMPT_REVISIONS,
        );
        next.set(promptKey(id, version), {
          id: entry.ref.id,
          version: entry.ref.version,
          currentRevisionId: revision.id,
          revisions,
        });
        await commit(next);
        return responseFor(entry, entries.get(promptKey(id, version)));
      });
    },

    async reset(id, version) {
      const entry = requireCatalogEntry(id, version);
      return serialize(async () => {
        const key = promptKey(id, version);
        const currentState = entries.get(key);
        if (!currentState || currentState.currentRevisionId === null) {
          return responseFor(entry, currentState);
        }
        const next = new Map(entries);
        next.set(key, {
          ...cloneEntry(currentState),
          currentRevisionId: null,
        });
        await commit(next);
        return responseFor(entry, entries.get(key));
      });
    },

    async rollback(id, version, input) {
      const parsed = promptRollbackInputSchema.parse(input);
      const entry = requireCatalogEntry(id, version);
      return serialize(async () => {
        const key = promptKey(id, version);
        const currentState = entries.get(key);
        const revision = currentState?.revisions.find(
          (item) => item.id === parsed.revisionId,
        );
        if (!currentState || !revision) {
          throw new ServiceError(
            "prompt_revision_not_found",
            "提示词历史版本不存在。",
          );
        }
        if (currentState.currentRevisionId === revision.id) {
          return responseFor(entry, currentState);
        }
        const next = new Map(entries);
        next.set(key, {
          ...cloneEntry(currentState),
          currentRevisionId: revision.id,
        });
        await commit(next);
        return responseFor(entry, entries.get(key));
      });
    },
  };
}
