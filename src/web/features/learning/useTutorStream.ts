import { useCallback, useEffect, useRef, useState } from "react";
import type { StreamEventPayload } from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
import { streamSse } from "../../api/sse.js";

export type DoneStreamPayload = StreamEventPayload<"done">;

export type TutorStreamStatus = "idle" | "streaming" | "error" | "canceled";

export interface TutorStreamStartOptions {
  readonly path: string;
  readonly body?: unknown;
  readonly onDone: (payload: DoneStreamPayload) => void;
  readonly onError?: (message: string) => void;
  readonly onCanceled?: () => void;
}

interface StreamState {
  readonly status: TutorStreamStatus;
  readonly text: string;
  readonly error: string | null;
}

const INITIAL_STATE: StreamState = {
  status: "idle",
  text: "",
  error: null,
};

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export interface TutorStreamRunHandlers {
  readonly isActive: () => boolean;
  readonly onDelta: (text: string) => void;
  readonly onDone: (payload: DoneStreamPayload) => void;
  readonly onError: (message: string) => void;
  readonly onCanceled: () => void;
}

/**
 * 消费一次 SSE 生成流，统一处理 delta、服务端 error、done、取消和意外结束。
 * 过期的请求通过 isActive 返回 false 被忽略，不更新调用方状态。
 */
export async function runTutorStream(
  path: string,
  body: unknown,
  signal: AbortSignal,
  handlers: TutorStreamRunHandlers,
): Promise<void> {
  let terminal = false;
  let failure: string | null = null;

  try {
    await streamSse(path, {
      body,
      signal,
      onEvent: (event) => {
        if (!handlers.isActive()) return;
        if (event.event === "delta") {
          handlers.onDelta(event.data.text);
        } else if (event.event === "error") {
          failure = event.data.message;
          handlers.onError(failure);
        } else if (event.event === "done") {
          terminal = true;
          handlers.onDone(event.data);
        }
      },
    });

    if (!handlers.isActive() || terminal || failure !== null) return;
    if (signal.aborted) {
      handlers.onCanceled();
      return;
    }
    handlers.onError("事件流意外结束，请重试。");
  } catch (error) {
    if (!handlers.isActive() || terminal || failure !== null) return;
    if (isAbortError(error)) {
      handlers.onCanceled();
    } else {
      handlers.onError(getErrorMessage(error));
    }
  }
}

export function useTutorStream() {
  const [state, setState] = useState<StreamState>(INITIAL_STATE);
  const abortRef = useRef<AbortController | null>(null);
  const tokenRef = useRef(0);

  useEffect(
    () => () => {
      tokenRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  const start = useCallback(
    async ({
      path,
      body,
      onDone,
      onError,
      onCanceled,
    }: TutorStreamStartOptions) => {
      const token = ++tokenRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setState({ status: "streaming", text: "", error: null });
      const isActive = () => token === tokenRef.current;

      await runTutorStream(path, body, controller.signal, {
        isActive,
        onDelta: (text) => {
          setState((current) =>
            current.status === "streaming"
              ? { ...current, text: current.text + text }
              : current,
          );
        },
        onDone: (payload) => {
          onDone(payload);
          if (isActive()) setState(INITIAL_STATE);
        },
        onError: (message) => {
          setState({ status: "error", text: "", error: message });
          onError?.(message);
        },
        onCanceled: () => {
          setState({ status: "canceled", text: "", error: null });
          onCanceled?.();
        },
      });

      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    },
    [],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return {
    ...state,
    isStreaming: state.status === "streaming",
    start,
    cancel,
  };
}
