import { describe, expect, it } from "vitest";
import { renderMarkdownToSafeHtml } from "../../src/server/markdown.js";

describe("renderMarkdownToSafeHtml", () => {
  it("renders headings, lists, and fenced code", () => {
    const html = renderMarkdownToSafeHtml(
      "## 问题背景\n\n- 第一点\n- 第二点\n\n```ts\nconst answer = 42;\n```",
    );

    expect(html).toContain("<h2>问题背景</h2>");
    expect(html).toContain("<li>第一点</li>");
    expect(html).toContain("<pre><code class=\"language-ts\">");
  });

  it("allows safe links and marks them as external", () => {
    const html = renderMarkdownToSafeHtml("[参考](https://example.com/docs)");

    expect(html).toContain('href="https://example.com/docs"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
  });

  it("escapes raw HTML instead of passing it through", () => {
    const html = renderMarkdownToSafeHtml(
      "<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>",
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("does not render Markdown images", () => {
    const html = renderMarkdownToSafeHtml(
      "![示意](https://example.com/diagram.png)",
    );

    expect(html).not.toContain("<img");
  });

  it("blocks dangerous link protocols", () => {
    const html = renderMarkdownToSafeHtml(
      [
        "[脚本](javascript:alert(1))",
        "[数据](data:text/html,<script>alert(1)</script>)",
        "[相对协议](//example.com/path)",
      ].join("\n\n"),
    );

    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="data:');
    expect(html).not.toContain('href="//example.com');
  });
});
