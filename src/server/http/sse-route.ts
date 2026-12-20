import type { NextFunction, Response } from "express";
import type { ClientLearningEvent } from "../../shared/index.js";
import { mapError } from "./errors.js";
import { createResponseAbortSignal } from "./request-signal.js";
import { startSseStream, writeSseEvent } from "./sse.js";

export interface SseRouteHandlers {
  readonly signal: AbortSignal;
  readonly onStart: () => void;
  readonly onDelta: (text: string) => void;
}

export interface SseRouteResult {
  readonly event: ClientLearningEvent;
  readonly html: string;
}

/**
 * SSE 路由的统一错误边界：预检失败走普通 JSON 错误处理；
 * 开始流后才失败的请求以 error 事件结束。
 */
export async function runSseRoute(
  res: Response,
  next: NextFunction,
  run: (handlers: SseRouteHandlers) => Promise<SseRouteResult>,
): Promise<void> {
  let sseStarted = false;
  const signal = createResponseAbortSignal(res);

  try {
    const result = await run({
      signal,
      onStart: () => {
        startSseStream(res);
        sseStarted = true;
      },
      onDelta: (text) => {
        if (!res.writableEnded && !res.destroyed) {
          writeSseEvent(res, "delta", { text });
        }
      },
    });

    if (!res.writableEnded && !res.destroyed) {
      writeSseEvent(res, "done", { event: result.event, html: result.html });
      res.end();
    }
  } catch (error) {
    if (!sseStarted) {
      next(error);
      return;
    }

    if (!res.writableEnded && !res.destroyed) {
      const payload = mapError(error);
      writeSseEvent(res, "error", { code: payload.code, message: payload.message });
      res.end();
    }
  }
}
