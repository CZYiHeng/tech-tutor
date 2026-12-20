import { ModelError } from "../ai/model-runner.js";

export const MAX_GENERATED_TEXT_LENGTH = 60_000;

/**
 * 汇总流式模型输出。取消、超长或空输出都抛出 ModelError，
 * 由调用方保证出错时不写入半成品事件。
 */
export async function consumeGeneratedText(
  chunks: AsyncIterable<string>,
  signal: AbortSignal | undefined,
  onDelta: ((text: string) => void) | undefined,
): Promise<string> {
  let rawContent = "";

  for await (const chunk of chunks) {
    if (signal?.aborted) {
      throw new ModelError("aborted", "模型请求已取消。");
    }
    if (chunk.length === 0) continue;
    if (rawContent.length + chunk.length > MAX_GENERATED_TEXT_LENGTH) {
      throw new ModelError("invalid_response", "模型返回的内容不符合要求。");
    }
    rawContent += chunk;
    onDelta?.(chunk);
  }

  if (signal?.aborted) {
    throw new ModelError("aborted", "模型请求已取消。");
  }

  const content = rawContent.trim();
  if (content.length === 0) {
    throw new ModelError("invalid_response", "模型返回的内容不符合要求。");
  }
  return content;
}
