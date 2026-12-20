/**
 * 从模型输出中提取第一个完整的 JSON 对象。容忍代码围栏和前后说明，
 * 但不会把缺花括号或损坏的 JSON 当成有效结果。
 */
export function extractJsonObject(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;

  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // 继续尝试从说明文字或代码围栏中提取。
  }

  const start = trimmed.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < trimmed.length; index += 1) {
    const character = trimmed.charAt(index);

    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }

    if (character === '"') {
      inString = true;
    } else if (character === "{") {
      depth += 1;
    } else if (character === "}") {
      depth -= 1;
      if (depth === 0) return trimmed.slice(start, index + 1);
    }
  }

  return null;
}
