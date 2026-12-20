import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/web",
);

async function collectTypescriptFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTypescriptFiles(fullPath)));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("HTML injection boundary", () => {
  it("only MarkdownContent uses dangerouslySetInnerHTML", async () => {
    const files = await collectTypescriptFiles(webRoot);
    const injectionFiles: string[] = [];
    for (const file of files) {
      const source = await readFile(file, "utf8");
      if (source.includes("dangerouslySetInnerHTML")) {
        injectionFiles.push(path.relative(webRoot, file).replaceAll("\\", "/"));
      }
    }

    expect(injectionFiles).toEqual(["components/MarkdownContent.tsx"]);
  });
});
