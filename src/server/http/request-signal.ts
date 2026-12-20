import type { Response } from "express";

/**
 * 客户端在流式生成期间断开时中止上游请求。正常响应结束不会触发中止。
 */
export function createResponseAbortSignal(res: Response): AbortSignal {
  const controller = new AbortController();
  res.once("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  return controller.signal;
}
