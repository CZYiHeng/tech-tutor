import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { UnitKind } from "../../../shared/index.js";
import {
  runTutorStream,
  type DoneStreamPayload,
  type TutorStreamStatus,
} from "./useTutorStream.js";

export type LearningStreamKind = "explanation" | "chat";
export type LearningStreamKey = `${LearningStreamKind}:${UnitKind}`;

export function explanationStreamKey(unit: UnitKind): LearningStreamKey {
  return `explanation:${unit}`;
}

export function chatStreamKey(unit: UnitKind): LearningStreamKey {
  return `chat:${unit}`;
}

function parseLearningStreamKey(key: LearningStreamKey): {
  readonly kind: LearningStreamKind;
  readonly unit: UnitKind;
} {
  const separator = key.indexOf(":");
  return {
    kind: key.slice(0, separator) as LearningStreamKind,
    unit: key.slice(separator + 1) as UnitKind,
  };
}

export interface LearningStreamChannelState {
  readonly status: TutorStreamStatus;
  readonly text: string;
  readonly error: string | null;
  readonly pendingQuestion: string | null;
  readonly completionCount: number;
}

const INITIAL_CHANNEL_STATE: LearningStreamChannelState = {
  status: "idle",
  text: "",
  error: null,
  pendingQuestion: null,
  completionCount: 0,
};

export interface LearningStreamStartOptions {
  readonly path: string;
  readonly body?: unknown;
  readonly pendingQuestion?: string;
}

export interface ActiveLearningStream {
  readonly key: LearningStreamKey;
  readonly kind: LearningStreamKind;
  readonly unit: UnitKind;
}

export interface LearningStreamSummary {
  readonly active: readonly ActiveLearningStream[];
}

interface ChannelRuntime {
  snapshot: LearningStreamChannelState;
  listeners: Set<() => void>;
  token: number;
  controller: AbortController | null;
}

/**
 * 学习页内的流式生成池：按单元和类型保留状态，切换单元时请求继续运行。
 * 它只挂在学习页的 LearningStreamsProvider 下，不进入全局 store。
 */
class LearningStreamPool {
  readonly #channels = new Map<LearningStreamKey, ChannelRuntime>();
  readonly #summaryListeners = new Set<() => void>();
  #summary: LearningStreamSummary = { active: [] };

  constructor(
    private readonly getOnDone: () => (payload: DoneStreamPayload) => void,
  ) {}

  #channel(key: LearningStreamKey): ChannelRuntime {
    let channel = this.#channels.get(key);
    if (!channel) {
      channel = {
        snapshot: INITIAL_CHANNEL_STATE,
        listeners: new Set(),
        token: 0,
        controller: null,
      };
      this.#channels.set(key, channel);
    }
    return channel;
  }

  getChannelSnapshot(key: LearningStreamKey): LearningStreamChannelState {
    return this.#channels.get(key)?.snapshot ?? INITIAL_CHANNEL_STATE;
  }

  subscribeChannel(key: LearningStreamKey, listener: () => void): () => void {
    const channel = this.#channel(key);
    channel.listeners.add(listener);
    return () => {
      channel.listeners.delete(listener);
    };
  }

  getSummarySnapshot(): LearningStreamSummary {
    return this.#summary;
  }

  subscribeSummary(listener: () => void): () => void {
    this.#summaryListeners.add(listener);
    return () => {
      this.#summaryListeners.delete(listener);
    };
  }

  #notifyChannel(channel: ChannelRuntime): void {
    for (const listener of [...channel.listeners]) listener();
  }

  #refreshSummary(): void {
    const active = [...this.#channels.entries()]
      .filter(([, channel]) => channel.snapshot.status === "streaming")
      .map(([key]) => ({ key, ...parseLearningStreamKey(key) }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const current = this.#summary.active;
    if (
      active.length === current.length &&
      active.every((item, index) => item.key === current[index]?.key)
    ) {
      return;
    }
    this.#summary = { active };
    for (const listener of [...this.#summaryListeners]) listener();
  }

  #setState(key: LearningStreamKey, next: LearningStreamChannelState): void {
    const channel = this.#channel(key);
    const wasStreaming = channel.snapshot.status === "streaming";
    channel.snapshot = next;
    this.#notifyChannel(channel);
    if (wasStreaming !== (next.status === "streaming")) {
      this.#refreshSummary();
    }
  }

  async start(
    key: LearningStreamKey,
    { path, body, pendingQuestion }: LearningStreamStartOptions,
  ): Promise<void> {
    const channel = this.#channel(key);
    const token = ++channel.token;
    channel.controller?.abort();
    const controller = new AbortController();
    channel.controller = controller;
    this.#setState(key, {
      ...channel.snapshot,
      status: "streaming",
      text: "",
      error: null,
      pendingQuestion: pendingQuestion ?? null,
    });

    const isActive = () => channel.token === token;
    await runTutorStream(path, body, controller.signal, {
      isActive,
      onDelta: (text) => {
        this.#setState(key, {
          ...channel.snapshot,
          text: channel.snapshot.text + text,
        });
      },
      onDone: (payload) => {
        try {
          this.getOnDone()(payload);
        } finally {
          if (isActive()) {
            this.#setState(key, {
              ...channel.snapshot,
              status: "idle",
              text: "",
              error: null,
              pendingQuestion: null,
              completionCount: channel.snapshot.completionCount + 1,
            });
          }
        }
      },
      onError: (message) => {
        this.#setState(key, {
          ...channel.snapshot,
          status: "error",
          text: "",
          error: message,
        });
      },
      onCanceled: () => {
        this.#setState(key, {
          ...channel.snapshot,
          status: "canceled",
          text: "",
          error: null,
        });
      },
    });

    if (channel.token === token && channel.controller === controller) {
      channel.controller = null;
    }
  }

  cancel(key: LearningStreamKey): void {
    this.#channels.get(key)?.controller?.abort();
  }

  abortAll(): void {
    for (const channel of this.#channels.values()) {
      channel.token += 1;
      channel.controller?.abort();
      channel.controller = null;
    }
  }
}

const LearningStreamsContext =
  createContext<LearningStreamPool | null>(null);

export function LearningStreamsProvider({
  onDone,
  children,
}: {
  readonly onDone: (payload: DoneStreamPayload) => void;
  readonly children: ReactNode;
}) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const poolRef = useRef<LearningStreamPool | null>(null);
  if (poolRef.current === null) {
    poolRef.current = new LearningStreamPool(() => onDoneRef.current);
  }
  const pool = poolRef.current;

  useEffect(
    () => () => {
      pool.abortAll();
    },
    [pool],
  );

  return (
    <LearningStreamsContext.Provider value={pool}>
      {children}
    </LearningStreamsContext.Provider>
  );
}

function useLearningStreams(): LearningStreamPool {
  const pool = useContext(LearningStreamsContext);
  if (!pool) {
    throw new Error("LearningStreamsProvider is missing");
  }
  return pool;
}

export function useLearningStreamChannel(key: LearningStreamKey) {
  const pool = useLearningStreams();
  const subscribe = useCallback(
    (listener: () => void) => pool.subscribeChannel(key, listener),
    [key, pool],
  );
  const getSnapshot = useCallback(
    () => pool.getChannelSnapshot(key),
    [key, pool],
  );
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const start = useCallback(
    (options: LearningStreamStartOptions) => pool.start(key, options),
    [key, pool],
  );
  const cancel = useCallback(() => pool.cancel(key), [key, pool]);

  return {
    ...state,
    isStreaming: state.status === "streaming",
    start,
    cancel,
  };
}

export function useLearningStreamSummary() {
  const pool = useLearningStreams();
  const subscribe = useCallback(
    (listener: () => void) => pool.subscribeSummary(listener),
    [pool],
  );
  const getSnapshot = useCallback(() => pool.getSummarySnapshot(), [pool]);
  const summary = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const cancel = useCallback(
    (key: LearningStreamKey) => pool.cancel(key),
    [pool],
  );

  return {
    active: summary.active,
    cancel,
  };
}
