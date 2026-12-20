import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";

const markdown = new MarkdownIt({
  html: false,
  breaks: false,
  linkify: false,
  typographer: false,
});

// 讲解只渲染为安全的 Markdown 子集：不接受原始 HTML 和图片。
markdown.disable(["image"]);
markdown.validateLink = (url: string): boolean => /^(https?:|mailto:)/i.test(url.trim());

const allowedTags = [
  "a",
  "blockquote",
  "br",
  "code",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
];

/**
 * 把助手的 Markdown 渲染成可安全注入的 HTML。
 * 原始 HTML 关闭、图片禁用、链接协议白名单，并在输出端再做一次清洗。
 */
export function renderMarkdownToSafeHtml(source: string): string {
  const rendered = markdown.render(source);
  return sanitizeHtml(rendered, {
    allowedTags,
    allowedAttributes: {
      a: ["href", "title", "rel", "target"],
      code: ["class"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    transformTags: {
      a: (_tagName, attribs) => ({
        tagName: "a",
        attribs: {
          ...attribs,
          rel: "noopener noreferrer",
          target: "_blank",
        },
      }),
    },
  });
}
