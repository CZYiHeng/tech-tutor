import { z } from "zod";
import type {
  ActivityRegistry,
  ActivityRegistryEntry,
  AiUseCase,
  GenerationMeta,
  ReviewRequest,
  ReviewResult,
  RubricReviewer,
  Submission,
  VerificationInput,
  VerificationResult,
  VerificationStrategy,
} from "../../src/shared/index.js";
import { InMemoryActivityRegistry } from "../../src/shared/index.js";
import type { PromptBackedAiUseCase } from "../../src/server/ai/index.js";
import { InMemoryAiUseCaseRegistry } from "../../src/server/ai/index.js";
import { toClientLearningEvents } from "../../src/server/projection.js";
import { FileCourseStore } from "../../src/server/store/index.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? (<T>() => T extends B ? 1 : 2) extends <T>() => T extends A ? 1 : 2
      ? true
      : false
    : false;
type Expect<T extends true> = T;
type Assignable<From, To> = [From] extends [To] ? true : false;

/*
 * 这个文件只做类型检查，由 tsconfig.contracts.json 检查。
 * 它验证未来活动、AI 用例、评审、验证和提交变体可以依赖公开契约接入。
 */

const reviewResult: ReviewResult = {
  overall: "partial",
  criteria: [
    {
      criterion: "说明了关键机制",
      result: "partial",
      evidence: "回答提到了机制，但没有展开。",
      comment: "可以补充具体步骤。",
    },
  ],
  feedback: "方向正确，但还需要说明机制。",
  nextStep: "补充关键机制的步骤。",
};

const reviewMeta: GenerationMeta = {
  model: "test-model",
  promptId: "test.review",
  promptVersion: "1",
};

const rubricReviewer: RubricReviewer = {
  async review() {
    return { review: reviewResult, meta: reviewMeta };
  },
};

const objectiveVerification: VerificationStrategy = {
  async verify(input) {
    const submission: Submission = input.submission;
    return {
      status: submission.type === "text" ? "inconclusive" : "failed",
      evidence: `已检查 ${input.criteria.length} 条标准`,
    };
  },
};

const promptBackedUseCase: PromptBackedAiUseCase<
  { topic: string },
  { summary: string }
> = {
  id: "test.summary",
  version: "1",
  prompt: { id: "test.summary", version: "1" },
  inputSchema: z.object({ topic: z.string() }),
  outputSchema: z.object({ summary: z.string() }),
};
const useCases = new InMemoryAiUseCaseRegistry();
useCases.register(promptBackedUseCase);

interface TestActivityDefinition extends ActivityRegistryEntry {
  readonly type: "test.activity";
  readonly eventSchema: z.ZodType<{
    readonly note: string;
    readonly hidden: string;
  }>;
}

const activityRegistry: ActivityRegistry<TestActivityDefinition> =
  new InMemoryActivityRegistry<TestActivityDefinition>();
activityRegistry.register({
  type: "test.activity",
  eventSchema: z.object({ note: z.string(), hidden: z.string() }),
});

type TestEvent = {
  readonly id: string;
  readonly type: "test.activity";
  readonly data: { readonly note: string; readonly hidden: string };
};
type TestClientEvent = {
  readonly id: string;
  readonly type: "test.activity";
  readonly data: { readonly note: string };
};

const testEventSchema: z.ZodType<TestEvent> = z.object({
  id: z.string(),
  type: z.literal("test.activity"),
  data: z.object({ note: z.string(), hidden: z.string() }),
});
const extensionStore = new FileCourseStore<TestEvent>(
  "/tmp/tech-tutor-contracts",
  { eventSchema: testEventSchema },
);
const projectedTestEvents: TestClientEvent[] = toClientLearningEvents(
  [] as TestEvent[],
  (event) => ({
    id: event.id,
    type: event.type,
    data: { note: event.data.note },
  }),
);

const textSubmission: Submission = { type: "text", content: "我的答案" };

type _reviewRequestUsesSubmission = Expect<
  Equal<ReviewRequest["submission"], Submission>
>;
type _verificationInputUsesSubmission = Expect<
  Equal<VerificationInput["submission"], Submission>
>;
type _verificationStatus = Expect<
  Equal<
    VerificationResult["status"],
    "verified" | "failed" | "inconclusive"
  >
>;
type _promptBackedUseCase = Expect<
  Assignable<
    typeof promptBackedUseCase,
    AiUseCase<{ topic: string }, { summary: string }>
  >
>;

void rubricReviewer;
void objectiveVerification;
void activityRegistry;
void extensionStore;
void projectedTestEvents;
void textSubmission;
