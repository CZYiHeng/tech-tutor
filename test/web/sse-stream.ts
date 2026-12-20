import { HttpResponse } from "msw";

const encoder = new TextEncoder();

export interface TestSseStream {
  readonly response: HttpResponse;
  readonly sendEvent: (event: string, data: unknown) => void;
  readonly close: () => void;
}

/**
 * 可控的 SSE 响应流，用来在组件测试里依次送出 delta/done/error 或中途取消。
 */
export function createTestSseStream(): TestSseStream {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value;
    },
    cancel() {
      closed = true;
    },
  });

  const close = () => {
    if (closed || !controller) return;
    closed = true;
    controller.close();
  };

  return {
    response: new HttpResponse(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }),
    sendEvent(event, data) {
      if (closed || !controller) return;
      try {
        controller.enqueue(
          encoder.encode(
            `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
          ),
        );
      } catch {
        closed = true;
      }
    },
    close,
  };
}
