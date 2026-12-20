import type { LearningEvent } from "../shared/index.js";
import { renderMarkdownToSafeHtml } from "./markdown.js";

/**
 * 为讲解和追问的助手内容生成可注入的安全 HTML。
 * 历史读取和 SSE done 使用同一套服务端渲染规则。
 */
export function renderLearningHistoryHtml(
  events: readonly LearningEvent[],
): Record<string, string> {
  const rendered: Record<string, string> = {};
  for (const event of events) {
    if (event.type === "explanation") {
      rendered[event.id] = renderMarkdownToSafeHtml(event.data.content);
    } else if (event.type === "chat") {
      rendered[event.id] = renderMarkdownToSafeHtml(event.data.assistant.content);
    } else if (event.type === "focus.lesson") {
      rendered[event.id] = renderMarkdownToSafeHtml(event.data.content);
    } else if (event.type === "example") {
      rendered[event.id] = renderMarkdownToSafeHtml(event.data.content);
    }
  }
  return rendered;
}
