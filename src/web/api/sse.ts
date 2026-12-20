import {
  streamEventSchemas,
  type StreamEvent,
  type StreamEventName,
  type StreamEventPayload,
} from "../../shared/index.js";
import {
  ApiClientError,
  apiErrorFromResponse,
  resolveApiUrl,
} from "./client.js";

export interface StreamRequestOptions {
  readonly method?: "POST";
  readonly body?: unknown;
  readonly signal?: AbortSignal;
  readonly onEvent: (event: StreamEvent) => void;
}

function invalidStream(message = "服务器流数据格式不正确"): ApiClientError {
  return new ApiClientError(200, "invalid_stream", message);
}

export function parseSseBlock(block: string): StreamEvent | null {
  let eventName: string | null = null;
  const dataLines: string[] = [];

  for (const line of block.split(/\r?\n/)) {
    if (line === "" || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") {
      eventName = value;
    } else if (field === "data") {
      dataLines.push(value);
    }
  }

  if (eventName === null || dataLines.length === 0) return null;
  if (!(eventName in streamEventSchemas)) {
    throw invalidStream(`未知的事件流事件：${eventName}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(dataLines.join("\n"));
  } catch {
    throw invalidStream();
  }

  const name = eventName as StreamEventName;
  const parsed = streamEventSchemas[name].safeParse(raw);
  if (!parsed.success) {
    throw invalidStream();
  }
  return {
    event: name,
    data: parsed.data,
  } as StreamEvent;
}

export async function streamSse(
  path: string,
  { method = "POST", body, signal, onEvent }: StreamRequestOptions,
): Promise<void> {
  const headers = new Headers({ Accept: "text/event-stream" });
  let initBody: string | undefined;
  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
    initBody = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(resolveApiUrl(path), {
      method,
      headers,
      body: initBody,
      signal,
    });
  } catch (error) {
    if (
      (error instanceof DOMException && error.name === "AbortError") ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      throw error;
    }
    throw new ApiClientError(
      0,
      "network_error",
      "无法连接服务器，请确认 TechTutor 服务正在运行。",
    );
  }

  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream") || !response.body) {
    throw invalidStream("服务器没有返回事件流");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const drain = () => {
    let separator = buffer.match(/\r?\n\r?\n/);
    while (separator !== null && separator.index !== undefined) {
      const block = buffer.slice(0, separator.index);
      buffer = buffer.slice(separator.index + separator[0].length);
      const event = parseSseBlock(block);
      if (event) onEvent(event);
      separator = buffer.match(/\r?\n\r?\n/);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      drain();
    }
    buffer += decoder.decode();
    drain();
    if (buffer.trim() !== "") {
      const event = parseSseBlock(buffer);
      if (event) onEvent(event);
    }
  } catch (error) {
    if (error instanceof ApiClientError) throw error;
    if (signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    throw invalidStream("事件流连接中断");
  } finally {
    reader.releaseLock();
  }
}
