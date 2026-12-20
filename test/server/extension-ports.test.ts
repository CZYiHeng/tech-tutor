import { describe, expect, it } from "vitest";
import type {
  Submission,
  VerificationStrategy,
} from "../../src/shared/index.js";

describe("extension ports", () => {
  it("supports an objective verification strategy outside AI feedback", async () => {
    const strategy: VerificationStrategy = {
      async verify(input) {
        const answer = input.submission.content;
        return {
          status: answer === "通过检查" ? "verified" : "failed",
          evidence: `检查了 ${input.criteria.length} 条标准。`,
        };
      },
    };
    const submission: Submission = { type: "text", content: "通过检查" };

    await expect(
      strategy.verify({
        submission,
        criteria: ["答案满足客观检查"],
        context: "由实现者提供可复现的检查方式",
      }),
    ).resolves.toEqual({
      status: "verified",
      evidence: "检查了 1 条标准。",
    });
    await expect(
      strategy.verify({
        submission: { type: "text", content: "没有通过" },
        criteria: ["答案满足客观检查"],
      }),
    ).resolves.toEqual({
      status: "failed",
      evidence: "检查了 1 条标准。",
    });
  });
});
