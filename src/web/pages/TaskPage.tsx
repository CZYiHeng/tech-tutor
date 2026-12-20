import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, CircleAlert, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { useForm, type UseFormReturn } from "react-hook-form";
import { Link, useParams } from "react-router-dom";
import { z } from "zod";
import type {
  ClientLearningEvent,
  CourseDetailResponse,
  ReviewResult,
  TaskSpec,
  TaskStatus,
  UnitKind,
} from "../../shared/index.js";
import { getErrorMessage } from "../api/client.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../components/ui/alert.js";
import { Badge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "../components/ui/card.js";
import { Label } from "../components/ui/label.js";
import { Skeleton } from "../components/ui/skeleton.js";
import { Textarea } from "../components/ui/textarea.js";
import { CourseErrorCard } from "../features/courses/CourseErrorCard.js";
import {
  useCourseDetail,
} from "../features/courses/hooks.js";
import {
  courseFocusPath,
  courseLearnPath,
} from "../features/courses/paths.js";
import {
  useGenerateTask,
  useSkipTask,
  useSubmitTaskAttempt,
} from "../features/tasks/hooks.js";
import {
  REVIEW_CRITERION_LABELS,
  REVIEW_OVERALL_LABELS,
  UNIT_KIND_LABELS,
  formatAttemptTime,
  isUnitKind,
  sectionTitle,
  taskStatusText,
} from "../lib/labels.js";
import { NotFoundPage } from "./NotFoundPage.js";

type TaskDefinitionEvent = Extract<
  ClientLearningEvent,
  { type: "task.definition" }
>;
type TaskAttemptEvent = Extract<ClientLearningEvent, { type: "task.attempt" }>;

const documentSchema = z.object({
  document: z
    .string()
    .trim()
    .min(1, "请填写设计文档")
    .max(12000, "设计文档最多 12000 个字符"),
});

type DocumentInput = z.infer<typeof documentSchema>;

export function TaskPage() {
  const params = useParams<{ id: string; kind: string }>();
  const id = params.id ?? "";
  const kind = params.kind ?? null;
  const detail = useCourseDetail(id);

  if (kind === null || !isUnitKind(kind)) {
    return <NotFoundPage />;
  }

  return (
    <div className="mx-auto max-w-[840px] space-y-6">
      <Link
        to={courseLearnPath(id, kind)}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        返回本单元学习页
      </Link>

      {detail.isPending ? <TaskLoading /> : null}
      {detail.isError ? (
        <CourseErrorCard
          error={detail.error}
          isFetching={detail.isFetching}
          onRetry={() => {
            void detail.refetch();
          }}
        />
      ) : null}
      {detail.data ? (
        <TaskContent detail={detail.data} courseId={id} unitKind={kind} />
      ) : null}
    </div>
  );
}

function TaskLoading() {
  return (
    <div className="space-y-4">
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        正在加载设计文档任务…
      </p>
      <Card>
        <CardHeader className="space-y-3">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-36 w-full" />
        </CardContent>
      </Card>
    </div>
  );
}

function TaskContent({
  detail,
  courseId,
  unitKind,
}: {
  readonly detail: CourseDetailResponse;
  readonly courseId: string;
  readonly unitKind: UnitKind;
}) {
  const { course, activities, progress } = detail;
  const unitEvents = activities.filter(
    (event): event is Extract<ClientLearningEvent, { unitId: UnitKind }> =>
      "unitId" in event && event.unitId === unitKind,
  );
  const definitionEvents = unitEvents.filter(
    (event): event is TaskDefinitionEvent =>
      event.type === "task.definition",
  );
  const attempts = unitEvents.filter(
    (event): event is TaskAttemptEvent => event.type === "task.attempt",
  );
  const explanationEvents = unitEvents.filter(
    (event): event is Extract<ClientLearningEvent, { type: "explanation" }> =>
      event.type === "explanation",
  );
  const unitProgress = progress.units.find(
    (unit) => unit.unitId === unitKind,
  );
  const explanationAvailable =
    unitProgress?.explanationAvailable ?? explanationEvents.length > 0;
  const latestAttempt = attempts.at(-1);
  const hasAttempts = attempts.length > 0;
  const skipped = unitProgress?.taskStatus === "skipped";

  const [error, setError] = useState<string | null>(null);
  const [resumeAfterSkip, setResumeAfterSkip] = useState(false);
  const [editing, setEditing] = useState(false);
  const generate = useGenerateTask(courseId, unitKind);
  const attempt = useSubmitTaskAttempt(courseId);
  const skip = useSkipTask(courseId, unitKind);
  const busy = generate.isPending || attempt.isPending || skip.isPending;

  const form = useForm<DocumentInput>({
    resolver: zodResolver(documentSchema),
    defaultValues: { document: "" },
  });
  const documentError = form.formState.errors.document?.message;

  const definition: TaskSpec | null =
    definitionEvents.at(-1)?.data ?? generate.data ?? null;
  const taskStatus: TaskStatus = hasAttempts
    ? "attempted"
    : skipped
      ? "skipped"
      : definition
        ? "defined"
        : unitProgress?.taskStatus ?? "not_started";
  const showDefinition = definition !== null;
  const showGenerate =
    definition === null && !skipped && !generate.isPending;
  const showResume =
    skipped && !resumeAfterSkip && !hasAttempts && !generate.isPending;
  const showSkip =
    !hasAttempts &&
    !skipped &&
    !generate.isPending &&
    !attempt.isPending &&
    !skip.isPending;
  const canAnswer = definition !== null && !hasAttempts && (!skipped || resumeAfterSkip);
  const showForm = canAnswer || (hasAttempts && editing);

  async function runGenerate() {
    setError(null);
    setResumeAfterSkip(false);
    setEditing(false);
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
    if (!explanationAvailable) return;
    void runGenerate();
  }

  async function handleSkip() {
    setError(null);
    setResumeAfterSkip(false);
    setEditing(false);
    try {
      await skip.mutateAsync();
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  function handleEdit() {
    setError(null);
    form.setValue("document", latestAttempt?.data.submission.content ?? "", {
      shouldDirty: true,
      shouldValidate: true,
    });
    setEditing(true);
  }

  const submitDocument = form.handleSubmit(async (values) => {
    if (!definition) return;
    setError(null);
    try {
      await attempt.mutateAsync({
        taskId: definition.taskId,
        input: {
          submission: { type: "document", content: values.document },
        },
      });
      form.reset({ document: "" });
      setEditing(false);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  });

  const unitNumber = String(
    course.outline.sections.findIndex((section) => section.kind === unitKind) + 1,
  ).padStart(2, "0");
  const section = course.outline.sections.find(
    (item) => item.kind === unitKind,
  );
  const unitTitle = sectionTitle(course, unitKind);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="eyebrow">
            第 {unitNumber} 单元 · {UNIT_KIND_LABELS[unitKind]}
          </p>
          <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-4xl">
            设计文档任务
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            本单元：{unitTitle}
          </p>
          {section ? (
            <p className="max-w-2xl border-l-2 border-l-warning pl-3.5 text-[13.5px] leading-relaxed text-ink-soft">
              <span className="font-medium text-foreground">本单元重点：</span>
              {section.focus}
            </p>
          ) : null}
        </div>
        <Badge variant={taskStatus === "attempted" ? "success" : "outline"}>
          {taskStatusText(
            taskStatus,
            unitProgress?.taskAttemptCount ?? attempts.length,
          )}
        </Badge>
      </div>

      {error ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <div className="space-y-1">
            <AlertTitle>任务操作失败</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      {!showDefinition && !skipped ? <TaskIntroduction /> : null}

      {skipped && !hasAttempts ? (
        <p className="rounded-sm border-l-2 border-l-border bg-muted/40 px-4 py-3 text-sm leading-relaxed text-muted-foreground">
          {showForm
            ? "已跳过设计文档任务；提交后会记录为已提交。"
            : definition
              ? "已跳过设计文档任务。可以继续学习，也可以稍后回来提交。"
              : "已跳过设计文档任务。之后仍然可以选择继续任务。"}
        </p>
      ) : null}

      {showDefinition && definition ? (
        <TaskDefinitionCard definition={definition} />
      ) : null}

      {!definition && !explanationAvailable && !skipped ? (
        <p className="text-sm text-muted-foreground">
          先完成本单元讲解，再开始设计文档任务。
        </p>
      ) : null}

      {!definition && skipped && !explanationAvailable ? (
        <p className="text-xs text-muted-foreground">
          先让本单元生成讲解，再继续设计文档任务。
        </p>
      ) : null}

      {latestAttempt ? (
        <TaskReview
          courseId={courseId}
          attempt={latestAttempt}
          attemptNumber={attempts.length}
        />
      ) : null}

      {latestAttempt && !editing ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={handleEdit}
          >
            修改并重提
          </Button>
        </div>
      ) : null}

      {definition && canAnswer ? (
        <TaskForm
          form={form}
          documentError={documentError}
          busy={busy}
          onSubmit={submitDocument}
        />
      ) : null}

      {hasAttempts && editing && definition ? (
        <TaskForm
          form={form}
          documentError={documentError}
          busy={busy}
          onSubmit={submitDocument}
          title="修改设计文档"
        />
      ) : null}

      {attempts.length > 1 ? (
        <TaskHistory attempts={attempts} courseId={courseId} />
      ) : null}

      {generate.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          正在生成设计文档任务…
        </p>
      ) : null}
      {skip.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          正在跳过任务…
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {showGenerate ? (
          <Button
            type="button"
            disabled={busy || !explanationAvailable}
            loading={generate.isPending}
            onClick={() => {
              void runGenerate();
            }}
          >
            生成任务
          </Button>
        ) : null}
        {showResume ? (
          <Button
            type="button"
            disabled={busy || (!definition && !explanationAvailable)}
            loading={generate.isPending}
            onClick={handleResume}
          >
            继续任务
          </Button>
        ) : null}
        {showSkip ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            loading={skip.isPending}
            onClick={() => {
              void handleSkip();
            }}
          >
            跳过任务
          </Button>
        ) : null}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        设计文档任务和 AI 评审都是学习辅助材料；评审按公开标准给出意见，不是客观验证。
      </p>
    </div>
  );
}

function TaskIntroduction() {
  return (
    <Card>
      <CardHeader className="space-y-2">
        <p className="eyebrow">实践 · Task</p>
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          把这一单元的理解落到一份设计文档里
        </h2>
        <CardDescription className="leading-relaxed">
          生成任务后，你会看到目标、交付物、约束、可用提示和评分标准。提交后，AI 会按标准逐条给出反馈；你可以根据反馈修改并重提。
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

function TaskDefinitionCard({
  definition,
}: {
  readonly definition: TaskSpec;
}) {
  return (
    <Card>
      <CardHeader className="space-y-2">
        <p className="eyebrow">任务定义</p>
        <h2 className="font-display text-2xl font-semibold leading-snug tracking-tight">
          {definition.title}
        </h2>
      </CardHeader>
      <CardContent className="space-y-5 text-sm leading-relaxed">
        <TaskField label="目标">
          <p className="whitespace-pre-wrap">{definition.goal}</p>
        </TaskField>
        <TaskField label="交付物">
          <p className="whitespace-pre-wrap">{definition.deliverable}</p>
        </TaskField>
        <TaskField label="约束">
          <ul className="list-disc space-y-1 pl-5">
            {definition.constraints.map((constraint) => (
              <li key={constraint}>{constraint}</li>
            ))}
          </ul>
        </TaskField>
        {definition.hints.length > 0 ? (
          <TaskField label="可用资料/提示">
            <ul className="list-disc space-y-1 pl-5">
              {definition.hints.map((hint) => (
                <li key={hint}>{hint}</li>
              ))}
            </ul>
          </TaskField>
        ) : null}
        <TaskField label="评分标准">
          <ol className="list-decimal space-y-1 pl-5">
            {definition.criteria.map((criterion) => (
              <li key={criterion}>{criterion}</li>
            ))}
          </ol>
        </TaskField>
      </CardContent>
    </Card>
  );
}

function TaskField({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </h3>
      <div className="mt-1.5">{children}</div>
    </section>
  );
}

function TaskForm({
  form,
  documentError,
  busy,
  onSubmit,
  title = "提交设计文档",
}: {
  readonly form: UseFormReturn<DocumentInput>;
  readonly documentError: string | undefined;
  readonly busy: boolean;
  readonly onSubmit: () => void;
  readonly title?: string;
}) {
  return (
    <Card>
      <CardHeader className="space-y-2">
        <p className="eyebrow">提交</p>
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        <CardDescription>
          用文字写出你的设计文档。最多 12000 个字符；提交后 AI 按评分标准给出逐条反馈。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="task-document">设计文档</Label>
            <Textarea
              id="task-document"
              rows={10}
              className="min-h-52"
              maxLength={12000}
              placeholder="按任务的交付物和约束写出你的设计文档…"
              aria-invalid={Boolean(documentError)}
              aria-describedby={
                documentError ? "task-document-error" : undefined
              }
              disabled={busy}
              {...form.register("document")}
            />
            {documentError ? (
              <p
                id="task-document-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {documentError}
              </p>
            ) : null}
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={busy} loading={busy}>
              {busy ? "正在评审…" : "提交并获取反馈"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function overallBadgeVariant(
  overall: ReviewResult["overall"],
): "success" | "warning" | "destructive" {
  return overall === "correct"
    ? "success"
    : overall === "partial"
      ? "warning"
      : "destructive";
}

function TaskReview({
  courseId,
  attempt,
  attemptNumber,
}: {
  readonly courseId: string;
  readonly attempt: TaskAttemptEvent;
  readonly attemptNumber: number;
}) {
  const review = attempt.data.review;
  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="eyebrow">评审反馈</p>
          <Badge variant="secondary">第 {attemptNumber} 次提交</Badge>
          <Badge variant={overallBadgeVariant(review.overall)}>
            {REVIEW_OVERALL_LABELS[review.overall]}
          </Badge>
        </div>
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          最近一次提交
        </h2>
        <CardDescription>
          AI 按评分标准给出的反馈，不是客观验证。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <TaskAttemptReviewDetails attempt={attempt} courseId={courseId} />
      </CardContent>
    </Card>
  );
}

function TaskHistory({
  attempts,
  courseId,
}: {
  readonly attempts: readonly TaskAttemptEvent[];
  readonly courseId: string;
}) {
  const previousAttempts = attempts.slice(0, -1);
  return (
    <section aria-labelledby="task-history-title" className="space-y-3">
      <div className="space-y-1">
        <h2
          id="task-history-title"
          className="font-display text-2xl font-semibold tracking-tight"
        >
          之前的提交
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          共 {previousAttempts.length} 次较早提交；展开可查看当时的文档和评审，记录不会改变。
        </p>
      </div>
      <div className="space-y-3">
        {previousAttempts
          .map((attempt, index) => ({
            attempt,
            attemptNumber: index + 1,
          }))
          .reverse()
          .map(({ attempt, attemptNumber }) => (
            <details
              key={attempt.id}
              className="rounded-sm border border-border bg-card"
            >
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <span className="font-medium">第 {attemptNumber} 次提交</span>
                <span className="text-xs text-muted-foreground">
                  {formatAttemptTime(attempt.at)}
                </span>
                <span className="ml-auto">
                  <Badge
                    variant={overallBadgeVariant(
                      attempt.data.review.overall,
                    )}
                  >
                    {REVIEW_OVERALL_LABELS[attempt.data.review.overall]}
                  </Badge>
                </span>
              </summary>
              <div className="space-y-5 border-t border-border px-4 py-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  AI 按评分标准给出的反馈，不是客观验证。
                </p>
                <TaskAttemptReviewDetails
                  attempt={attempt}
                  courseId={courseId}
                />
              </div>
            </details>
          ))}
      </div>
    </section>
  );
}

function TaskAttemptReviewDetails({
  attempt,
  courseId,
}: {
  readonly attempt: TaskAttemptEvent;
  readonly courseId: string;
}) {
  const review = attempt.data.review;
  return (
    <>
      <div className="border-l-2 border-l-input bg-background/60 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          你的设计文档
        </p>
        <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed">
          {attempt.data.submission.content}
        </p>
      </div>

      <div className="border-t border-border">
        {review.criteria.map((criterion, criterionIndex) => (
          <div
            key={`${criterion.criterion}-${criterionIndex}`}
            className="space-y-2 border-b border-border py-4"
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
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">依据：</span>
              {criterion.evidence}
            </p>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">说明：</span>
              {criterion.comment}
            </p>
            {criterion.learningPlan ? (
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-muted-foreground">
                  <span className="font-medium text-foreground">
                    {criterion.result === "met" ? "延伸计划：" : "修改计划："}
                  </span>
                  {criterion.learningPlan}
                </p>
                <Button
                  asChild
                  size="sm"
                  variant={criterion.result === "met" ? "default" : "outline"}
                  className="shrink-0"
                >
                  <Link
                    to={courseFocusPath(courseId, attempt.id, criterionIndex)}
                  >
                    {criterion.result === "met" ? "延伸学习" : "补强学习"}
                    <span className="sr-only">：{criterion.criterion}</span>
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            ) : null}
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
    </>
  );
}
