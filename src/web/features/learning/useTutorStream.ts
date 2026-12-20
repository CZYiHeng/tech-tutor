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

      let terminal = false;
      let failure: string | null = null;

      try {
        await streamSse(path, {
          body,
          signal: controller.signal,
          onEvent: (event) => {
            if (token !== tokenRef.current) return;
            if (event.event === "delta") {
              setState((current) =>
                current.status === "streaming"
                  ? { ...current, text: current.text + event.data.text }
                  : current,
              );
            } else if (event.event === "error") {
              failure = event.data.message;
              setState({
                status: "error",
                text: "",
                error: event.data.message,
              });
            } else if (event.event === "done") {
              terminal = true;
              onDone(event.data);
              setState(INITIAL_STATE);
            }
          },
        });

        if (token !== tokenRef.current) return;
        if (controller.signal.aborted && !terminal && failure === null) {
          setState({ status: "canceled", text: "", error: null });
          onCanceled?.();
          return;
        }
        if (failure !== null) {
          onError?.(failure);
        } else if (!terminal) {
          const message = "事件流意外结束，请重试。";
          setState({ status: "error", text: "", error: message });
          onError?.(message);
        }
      } catch (error) {
        if (token !== tokenRef.current || terminal) return;
        if (isAbortError(error)) {
          setState({ status: "canceled", text: "", error: null });
          onCanceled?.();
        } else {
          const message = getErrorMessage(error);
          setState({ status: "error", text: "", error: message });
          onError?.(message);
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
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
