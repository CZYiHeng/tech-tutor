import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, CircleAlert } from "lucide-react";
import {
  forwardRef,
  useId,
  useImperativeHandle,
  useState,
} from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { z } from "zod";
import type {
  CheckQuestion,
  ClientLearningEvent,
  ReviewResult,
  UnitKind,
  UnitProgressView,
} from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
import { courseFocusPath } from "../courses/paths.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../components/ui/alert.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "../../components/ui/card.js";
import { Label } from "../../components/ui/label.js";
import { Textarea } from "../../components/ui/textarea.js";
import {
  REVIEW_CRITERION_LABELS,
  REVIEW_OVERALL_LABELS,
} from "../../lib/labels.js";
import { cn } from "../../lib/utils.js";
import {
  useGenerateCheck,
  useSkipCheck,
  useSubmitCheckAttempt,
} from "./check-hooks.js";

const answerSchema = z.object({
  answer: z.string().trim().min(1, "答案不能为空").max(8000, "答案过长"),
});

type AnswerInput = z.infer<typeof answerSchema>;
type CheckDefinitionEvent = Extract<
  ClientLearningEvent,
  { type: "check.definition" }
>;
type CheckAttemptEvent = Extract<
  ClientLearningEvent,
  { type: "check.attempt" }
>;

export interface SelfCheckPanelHandle {
  start: () => void;
}

interface SelfCheckPanelProps {
  readonly courseId: string;
  readonly unit: UnitKind;
  readonly explanationAvailable: boolean;
  readonly events: readonly ClientLearningEvent[];
  readonly progress: UnitProgressView;
  readonly disabled: boolean;
}

export const SelfCheckPanel = forwardRef<
  SelfCheckPanelHandle,
  SelfCheckPanelProps
>(function SelfCheckPanel(
  {
    courseId,
    unit,
    explanationAvailable,
    events,
    progress,
    disabled,
  },
  ref,
) {
  const answerId = `${useId()}-answer`;
  const [error, setError] = useState<string | null>(null);
  const [resumeAfterSkip, setResumeAfterSkip] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const form = useForm<AnswerInput>({
    resolver: zodResolver(answerSchema),
    defaultValues: { answer: "" },
  });
  const generate = useGenerateCheck(courseId, unit);
  const attempt = useSubmitCheckAttempt(courseId);
  const skip = useSkipCheck(courseId, unit);

  const definitionEvents = events.filter(
    (event): event is CheckDefinitionEvent =>
      event.type === "check.definition",
  );
  const attempts = events.filter(
    (event): event is CheckAttemptEvent => event.type === "check.attempt",
  );
  const latestAttempt = attempts.at(-1);
  const definition = definitionEvents.at(-1)?.data ?? generate.data ?? null;
  const hasAttempts = attempts.length > 0;
  const skipped = progress.checkStatus === "skipped";
  const busy = generate.isPending || attempt.isPending || skip.isPending;

  const showQuestion = definition !== null;
  const showAnswerForm =
    definition !== null &&
    !hasAttempts &&
    (!skipped || resumeAfterSkip);
  const showRetryForm = hasAttempts && retrying;
  const showGenerate = definition === null && !skipped && !generate.isPending;
  const showResume =
    skipped && !resumeAfterSkip && !hasAttempts && !generate.isPending;
  const showSkip =
    !hasAttempts &&
    !skipped &&
    !generate.isPending &&
    !attempt.isPending;
  const status = generate.isPending
    ? "生成中"
    : attempt.isPending
      ? "评审中"
      : hasAttempts
        ? "已反馈"
        : skipped
          ? "已跳过"
          : definition
            ? "待回答"
            : "未开始";
  const statusVariant =
    status === "已反馈"
      ? "success"
      : status === "待回答"
        ? "default"
        : status === "生成中" || status === "评审中"
          ? "warning"
          : "outline";

  async function runGenerate() {
    setError(null);
    setResumeAfterSkip(false);
    setRetrying(false);
    try {
      await generate.mutateAsync();
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  function handleResume() {
    setError(null);
    if (definition) {
      setResumeAfterSkip(true);
      return;
    }
    void runGenerate();
  }

  async function handleSkip() {
    setError(null);
    setResumeAfterSkip(false);
    try {
      await skip.mutateAsync();
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  const submitAnswer = form.handleSubmit(async (values) => {
    if (!definition) return;
    setError(null);
    try {
      await attempt.mutateAsync({
        checkId: definition.checkId,
        input: {
          submission: { type: "text", content: values.answer },
        },
      });
      form.reset();
      setRetrying(false);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  });

  useImperativeHandle(ref, () => ({
    start() {
      if (disabled || busy || hasAttempts) return;
      if (definition) {
        if (skipped) setResumeAfterSkip(true);
        return;
      }
      if (explanationAvailable) void runGenerate();
    },
  }));

  return (
    <Card id="self-check-panel" className="scroll-mt-24">
      <CardHeader className="gap-2 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1.5">
            <p className="eyebrow">自检 · Check</p>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              自检
            </h2>
          </div>
          <Badge variant={statusVariant}>{status}</Badge>
        </div>
        <CardDescription>
          可选自检：AI 会按评分标准给出有依据的反馈，但这不是客观验证。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <div>
              <AlertTitle>自检操作失败</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </div>
          </Alert>
        ) : null}

        {generate.isPending ? (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            正在生成自检…
          </p>
        ) : null}
        {attempt.isPending ? (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            正在评审答案…
          </p>
        ) : null}

        {!definition && !skipped && !generate.isPending ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            生成一道按评分标准作答的自检题，用来检查你是否真正理解了这个单元。
          </p>
        ) : null}

        {skipped && !hasAttempts ? (
          <p className="rounded-sm border-l-2 border-l-border bg-muted/40 px-4 py-3 text-sm leading-relaxed text-muted-foreground">
            {showAnswerForm
              ? "已跳过自检；提交答案后会记录为已尝试。"
              : definition
                ? "已跳过自检。可以继续学习，也可以稍后回来作答。"
                : "已跳过自检。之后仍然可以选择继续自检。"}
          </p>
        ) : null}

        {showQuestion && definition ? (
          <CheckQuestionView question={definition} />
        ) : null}

        {hasAttempts && latestAttempt ? (
          <ReviewFeedback
            courseId={courseId}
            attempt={latestAttempt}
            attemptCount={attempts.length}
          />
        ) : null}

        {showAnswerForm || showRetryForm ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              void submitAnswer(event);
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor={answerId}>你的答案</Label>
              <Textarea
                id={answerId}
                placeholder="用自己的话回答上面的问题…"
                aria-invalid={Boolean(form.formState.errors.answer)}
                disabled={disabled || busy}
                {...form.register("answer")}
              />
              {form.formState.errors.answer?.message ? (
                <p className="text-sm text-destructive">
                  {form.formState.errors.answer.message}
                </p>
              ) : null}
            </div>
            <Button
              type="submit"
              disabled={disabled || busy}
              loading={attempt.isPending}
            >
              提交答案
            </Button>
          </form>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {showGenerate ? (
            <Button
              disabled={disabled || busy || !explanationAvailable}
              onClick={() => {
                void runGenerate();
              }}
            >
              生成自检
            </Button>
          ) : null}
          {showResume ? (
            <Button
              disabled={
                disabled ||
                busy ||
                (!definition && !explanationAvailable)
              }
              onClick={handleResume}
            >
              继续自检
            </Button>
          ) : null}
          {hasAttempts && !retrying ? (
            <Button
              disabled={disabled || busy}
              onClick={() => {
                setError(null);
                setRetrying(true);
              }}
            >
              再试一次
            </Button>
          ) : null}
          {showSkip ? (
            <Button
              variant="ghost"
              disabled={disabled || busy}
              loading={skip.isPending}
              onClick={() => {
                void handleSkip();
              }}
            >
              跳过自检
            </Button>
          ) : null}
        </div>

        {!definition &&
        !skipped &&
        !generate.isPending &&
        !explanationAvailable ? (
          <p className="text-xs text-muted-foreground">
            先让当前单元生成讲解，再开始自检。
          </p>
        ) : null}
        {!definition &&
        skipped &&
        !generate.isPending &&
        !explanationAvailable ? (
          <p className="text-xs text-muted-foreground">
            先让当前单元生成讲解，再继续自检。
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
});

function CheckQuestionView({
  question,
}: {
  readonly question: CheckQuestion;
}) {
  return (
    <div className="rounded-sm border-l-2 border-l-warning bg-muted/40 px-5 py-4">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          问题
        </p>
        <p className="mt-1.5 text-base font-medium leading-relaxed">
          {question.question}
        </p>
      </div>
      <div className="mt-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          评分标准
        </p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-muted-foreground">
          {question.criteria.map((criterion) => (
            <li key={criterion}>{criterion}</li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function ReviewFeedback({
  courseId,
  attempt,
  attemptCount,
}: {
  readonly courseId: string;
  readonly attempt: CheckAttemptEvent;
  readonly attemptCount: number;
}) {
  const review: ReviewResult = attempt.data.review;
  const plannedCriteria = review.criteria
    .map((criterion, criterionIndex) => ({ criterion, criterionIndex }))
    .filter(({ criterion }) => criterion.learningPlan !== undefined);
  const reinforcement = plannedCriteria.filter(
    ({ criterion }) => criterion.result !== "met",
  );
  const extensions = plannedCriteria.filter(
    ({ criterion }) => criterion.result === "met",
  );
  const hasLearningPlans =
    reinforcement.length > 0 || extensions.length > 0;
  const hasBothPlanGroups =
    reinforcement.length > 0 && extensions.length > 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">第 {attemptCount} 次尝试</Badge>
        <Badge
          variant={
            review.overall === "correct"
              ? "success"
              : review.overall === "partial"
                ? "warning"
                : "destructive"
          }
        >
          {REVIEW_OVERALL_LABELS[review.overall]}
        </Badge>
      </div>

      <div className="border-l-2 border-l-input bg-background/60 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          你的回答
        </p>
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">
          {attempt.data.submission.content}
        </p>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        AI 按评分标准给出的反馈，不是客观验证。
      </p>

      <div className="border-t border-border">
        {review.criteria.map((criterion) => (
          <div
            key={criterion.criterion}
            className={cn(
              "border-b border-l-2 border-b-border px-4 py-4",
              criterion.result === "met"
                ? "border-l-success"
                : criterion.result === "partial"
                  ? "border-l-warning"
                  : "border-l-destructive",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-semibold leading-snug">
                {criterion.criterion}
              </p>
              <Badge
                variant={
                  criterion.result === "met"
                    ? "success"
                    : criterion.result === "partial"
                      ? "warning"
                      : "destructive"
                }
              >
                {REVIEW_CRITERION_LABELS[criterion.result]}
              </Badge>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">依据：</span>
              {criterion.evidence}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">说明：</span>
              {criterion.comment}
            </p>
          </div>
        ))}
      </div>

      <div className="space-y-1.5 border border-border bg-muted/40 p-4">
        <p className="text-sm leading-relaxed">
          <span className="font-semibold">总体反馈：</span>
          {review.feedback}
        </p>
        <p className="text-sm leading-relaxed">
          <span className="font-semibold">下一步：</span>
          {review.nextStep}
        </p>
      </div>

      {review.referenceAnswer ? (
        <section
          aria-label="参考作答"
          className="space-y-2 border-t border-border pt-5"
        >
          <div className="space-y-1">
            <h3 className="font-display text-lg font-semibold tracking-tight">
              参考作答
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              AI 根据题目、评分标准和参考要点生成，不是唯一正确答案，也不是客观验证。
            </p>
          </div>
          <p className="whitespace-pre-wrap border border-border bg-muted/40 p-4 text-sm leading-relaxed">
            {review.referenceAnswer}
          </p>
        </section>
      ) : null}

      {hasLearningPlans ? (
        <section
          aria-label="针对性学习计划"
          className="space-y-4 border-t border-border pt-5"
        >
          <div className="space-y-1">
            <h3 className="font-display text-lg font-semibold tracking-tight">
              针对性学习计划
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              AI 根据本次作答生成：未满足的先补强，已达到的再延伸。
            </p>
          </div>
          <div
            className={cn(
              "grid gap-5",
              hasBothPlanGroups && "sm:grid-cols-2",
            )}
          >
            {reinforcement.length > 0 ? (
              <div>
                <Badge variant="warning">先补强</Badge>
                <ul className="mt-3 border-t-2 border-t-warning">
                  {reinforcement.map(({ criterion, criterionIndex }) => (
                    <li
                      key={`${criterion.criterion}-${criterionIndex}`}
                      className="border-b border-border py-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-xs font-medium leading-snug text-muted-foreground">
                          {criterion.criterion}
                        </p>
                        <Button asChild size="sm" variant="outline" className="shrink-0">
                          <Link
                            to={courseFocusPath(
                              courseId,
                              attempt.id,
                              criterionIndex,
                            )}
                          >
                            补强学习
                            <span className="sr-only">：{criterion.criterion}</span>
                            <ArrowRight aria-hidden="true" />
                          </Link>
                        </Button>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">
                        {criterion.learningPlan}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {extensions.length > 0 ? (
              <div>
                <Badge variant="success">可以延伸</Badge>
                <ul className="mt-3 border-t-2 border-t-success">
                  {extensions.map(({ criterion, criterionIndex }) => (
                    <li
                      key={`${criterion.criterion}-${criterionIndex}`}
                      className="border-b border-border py-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-xs font-medium leading-snug text-muted-foreground">
                          {criterion.criterion}
                        </p>
                        <Button asChild size="sm" className="shrink-0">
                          <Link
                            to={courseFocusPath(
                              courseId,
                              attempt.id,
                              criterionIndex,
                            )}
                          >
                            延伸学习
                            <span className="sr-only">：{criterion.criterion}</span>
                            <ArrowRight aria-hidden="true" />
                          </Link>
                        </Button>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">
                        {criterion.learningPlan}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
