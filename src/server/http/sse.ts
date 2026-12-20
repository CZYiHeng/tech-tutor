import type { Response } from "express";
import type { StreamEventName, StreamEventPayload } from "../../shared/index.js";

export function startSseStream(res: Response): void {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
}

export function writeSseEvent<TEvent extends StreamEventName>(
  res: Response,
  event: TEvent,
  data: StreamEventPayload<TEvent>,
): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
