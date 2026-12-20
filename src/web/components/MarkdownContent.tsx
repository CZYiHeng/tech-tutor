import { cn } from "../lib/utils.js";

/**
 * 唯一允许注入 HTML 的展示组件。
 * html 必须来自服务端 renderMarkdownToSafeHtml（或 SSE done 中的同一结果）。
 */
export function MarkdownContent({
  html,
  className,
}: {
  readonly html: string;
  readonly className?: string;
}) {
  return (
    <div
      data-slot="markdown-content"
      className={cn("tutor-markdown", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
