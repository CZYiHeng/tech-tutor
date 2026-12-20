import path from "node:path";
import {
  DEFAULT_PROMPTS_DIR,
  writePromptManifest,
} from "../src/server/ai/prompt-registry.js";

async function main(): Promise<void> {
  const promptsDir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_PROMPTS_DIR;

  try {
    const manifest = await writePromptManifest(promptsDir);
    console.log(
      `已写入 ${path.join(promptsDir, "manifest.json")}（${manifest.prompts.length} 个提示词版本）`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

await main();
