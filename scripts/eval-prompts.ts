import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  buildEvalReport,
  compareEvalReports,
  parseEvalReport,
  renderEvalReportMarkdown,
  type EvalReport,
} from "../eval/report.js";
import {
  createTutorEvalProvider,
  createTutorJudgeProvider,
} from "../eval/providers.js";
import { createEvalRuntime } from "../eval/runtime.js";
import { buildEvalTestSuite } from "../eval/suite.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const reportDir = path.join(projectRoot, "eval", "reports");

function usage(): string {
  return [
    "用法：npm run eval:prompts -- [--baseline <report.json>]",
    "",
    "需要设置 TUTOR_BASE_URL 和 TUTOR_MODEL；可选 TUTOR_API_KEY。",
    "报告写入 eval/reports/（被 git 忽略），不会进入生产运行时。",
  ].join("\n");
}

function parseArgs(argv: readonly string[]): { baseline: string | null } {
  let baseline: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    }
    if (arg === "--baseline") {
      const next = argv[index + 1];
      if (!next) {
        throw new Error("--baseline 需要一个报告文件路径。");
      }
      baseline = next;
      index += 1;
      continue;
    }
    if (arg?.startsWith("--baseline=")) {
      baseline = arg.slice("--baseline=".length);
      if (!baseline) {
        throw new Error("--baseline 需要一个报告文件路径。");
      }
      continue;
    }
    throw new Error(`未知参数：${arg ?? ""}\n\n${usage()}`);
  }
  return { baseline };
}

function safeFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "_");
}

async function writeReport(report: EvalReport): Promise<{
  readonly jsonPath: string;
  readonly markdownPath: string;
}> {
  await mkdir(reportDir, { recursive: true });
  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");
  const stem = `${timestamp}-${safeFilePart(report.evalId)}`;
  const jsonPath = path.join(reportDir, `${stem}.json`);
  const markdownPath = path.join(reportDir, `${stem}.md`);
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const markdown = renderEvalReportMarkdown(report);
  await writeFile(jsonPath, json, "utf8");
  await writeFile(markdownPath, markdown, "utf8");
  await writeFile(path.join(reportDir, "latest.json"), json, "utf8");
  await writeFile(path.join(reportDir, "latest.md"), markdown, "utf8");
  return { jsonPath, markdownPath };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const runtime = await createEvalRuntime();

  // 在导入 Promptfoo 之前把本地状态指向被忽略的报告目录，避免污染用户主目录。
  process.env.PROMPTFOO_CONFIG_DIR ??= path.join(reportDir, ".promptfoo");
  process.env.PROMPTFOO_DISABLE_TELEMETRY ??= "1";
  process.env.PROMPTFOO_DISABLE_UPDATE ??= "1";
  process.env.METADATA_SERVER_DETECTION ??= "none";
  await mkdir(reportDir, { recursive: true });

  const { evaluate } = await import("promptfoo");
  const evaluateProvider = createTutorEvalProvider(runtime);
  const judgeProvider = createTutorJudgeProvider(runtime.modelRunner);
  const suite = buildEvalTestSuite(evaluateProvider, judgeProvider);

  const evalRecord = await evaluate(suite, {
    cache: false,
    maxConcurrency: 1,
    showProgressBar: false,
  });
  const report = buildEvalReport({
    evalId: evalRecord.id,
    results: evalRecord.results,
    model: runtime.modelId,
    promptManifest: runtime.promptManifest,
    promptManifestDigest: runtime.promptManifestDigest,
  });
  const paths = await writeReport(report);

  console.log("");
  console.log(
    `提示词评测完成：${report.summary.passed}/${report.summary.total} 通过，` +
      `${report.summary.failed} 未通过，${report.summary.errors} 错误。`,
  );
  console.log(`报告：${paths.markdownPath}`);
  console.log(`记录：${paths.jsonPath}`);
  console.log("LLM rubric 是辅助信号；请按报告末尾的人工复核清单检查输出。");

  if (args.baseline) {
    const baseline = parseEvalReport(
      await readFile(args.baseline, "utf8"),
      `基线报告 ${args.baseline}`,
    );
    console.log("");
    console.log("与基线比较：");
    console.log(compareEvalReports(baseline, report).join("\n"));
  }

  if (report.summary.failed > 0 || report.summary.errors > 0) {
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
