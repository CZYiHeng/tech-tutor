import { readFile } from "node:fs/promises";
import process from "node:process";
import {
  compareEvalReports,
  parseEvalReport,
} from "../eval/report.js";

function usage(): string {
  return "用法：npm run eval:compare -- <baseline.json> <current.json>";
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(usage());
    return;
  }
  if (args.length !== 2) {
    throw new Error(usage());
  }
  const [baselinePath, currentPath] = args;
  if (!baselinePath || !currentPath) {
    throw new Error(usage());
  }
  const baseline = parseEvalReport(
    await readFile(baselinePath, "utf8"),
    `基线报告 ${baselinePath}`,
  );
  const current = parseEvalReport(
    await readFile(currentPath, "utf8"),
    `当前报告 ${currentPath}`,
  );
  console.log(compareEvalReports(baseline, current).join("\n"));
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
