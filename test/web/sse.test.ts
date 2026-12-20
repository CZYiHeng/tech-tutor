import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSseBlock, streamSse } from "../../src/web/api/sse.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SSE client", () => {
  it("parses delta events, CRLF, and multiline data", () => {
    expect(
      parseSseBlock(
        'event: delta\r\ndata: {"text":\r\ndata: "你好"}',
      ),
    ).toEqual({
      event: "delta",
      data: { text: "你好" },
    });
  });

  it("rejects unknown events and invalid payloads", () => {
    expect(() => parseSseBlock("event: unknown\ndata: {}")).toThrow(
      /未知的事件流事件/,
    );
    expect(() => parseSseBlock('event: delta\ndata: {"text":1}')).toThrow(
      /服务器流数据格式不正确/,
    );
  });

  it("reads events split across stream chunks", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: delta\ndata: {"text":"你"}\n\n'));
        controller.enqueue(
          encoder.encode('event: delta\ndata: {"text":"好"}\n\nevent: delta\ndata: {"text":"！"}\n\n'),
        );
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    );
    const events: unknown[] = [];

    await streamSse("/api/courses/course-test-0001/units/problem/explanation", {
      onEvent: (event) => {
        events.push(event);
      },
    });

    expect(events).toEqual([
      { event: "delta", data: { text: "你" } },
      { event: "delta", data: { text: "好" } },
      { event: "delta", data: { text: "！" } },
    ]);
  });

  it("uses the server API error for non-stream errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              code: "explanation_required",
              message: "请先生成当前单元的讲解",
            },
          }),
          {
            status: 409,
            headers: { "content-type": "application/json" },
          },
        ),
      ),
    );

    await expect(
      streamSse("/api/courses/course-test-0001/units/problem/explanation", {
        onEvent: () => undefined,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "explanation_required",
    });
  });
});
