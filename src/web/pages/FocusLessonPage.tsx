import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleAlert, RefreshCw, Square } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import type {
  ClientLearningEvent,
  CourseDetailResponse,
  FocusLessonMode,
  FocusLessonRequest,
  ReviewCriterion,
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
  CardTitle,
} from "../components/ui/card.js";
import { Skeleton } from "../components/ui/skeleton.js";
import { MarkdownContent } from "../components/MarkdownContent.js";
import { CourseErrorCard } from "../features/courses/CourseErrorCard.js";
import {
  courseKeys,
  useCourseDetail,
} from "../features/courses/hooks.js";
import {
  courseFocusLessonPath,
  courseLearnPath,
  courseTaskPath,
} from "../features/courses/paths.js";
import {
  useTutorStream,
  type DoneStreamPayload,
} from "../features/learning/useTutorStream.js";
import {
  FOCUS_MODE_LABELS,
  REVIEW_CRITERION_LABELS,
  sectionTitle,
} from "../lib/labels.js";

type CheckAttemptEvent = Extract<
  ClientLearningEvent,
  { type: "check.attempt" }
>;
type TaskAttemptEvent = Extract<
  ClientLearningEvent,
  { type: "task.attempt" }
>;
type FocusAttemptEvent = CheckAttemptEvent | TaskAttemptEvent;
type TaskDefinitionEvent = Extract<
  ClientLearningEvent,
  { type: "task.definition" }
>;
type FocusLessonEvent = Extract<
  ClientLearningEvent,
  { type: "focus.lesson" }
>;
type ReviewCriterionWithPlan = ReviewCriterion & {
  readonly learningPlan: string;
};

function parseCriterionIndex(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function findAttempt(
  detail: CourseDetailResponse,
  attemptId: string,
): FocusAttemptEvent | undefined {
  return detail.activities.find(
    (event): event is FocusAttemptEvent =>
      (event.type === "check.attempt" || event.type === "task.attempt") &&
      event.id === attemptId,
  );
}

function attemptSource(
  detail: CourseDetailResponse,
  attempt: FocusAttemptEvent,
): {
  readonly backPath: string;
  readonly backLabel: string;
  readonly sourceName: string;
  readonly attemptNumber: number;
} {
  const isTask = attempt.type === "task.attempt";
  const sameTypeAttempts = detail.activities.filter(
    (event): event is FocusAttemptEvent =>
      event.type === attempt.type &&
      "unitId" in event &&
      event.unitId === attempt.unitId,
  );
  return {
    backPath: isTask
      ? courseTaskPath(
          detail.course.id,
          attempt.unitId,
        )
      : courseLearnPath(detail.course.id, attempt.unitId),
    backLabel: isTask ? "返回任务评审" : "返回自检",
    sourceName: isTask ? "设计文档任务" : "自检",
    attemptNumber:
      sameTypeAttempts.findIndex((event) => event.id === attempt.id) + 1,
  };
}

function taskTitle(
  detail: CourseDetailResponse,
  attempt: TaskAttemptEvent,
): string | null {
  return (
    detail.activities
      .filter(
        (event): event is TaskDefinitionEvent =>
          event.type === "task.definition" &&
          event.data.taskId === attempt.data.taskId,
      )
      .at(-1)?.data.title ?? null
  );
}

function findFocusLesson(
  detail: CourseDetailResponse,
  attemptId: string,
  criterionIndex: number,
): FocusLessonEvent | undefined {
  return detail.activities
    .filter(
      (event): event is FocusLessonEvent =>
        event.type === "focus.lesson" &&
        event.data.attemptId === attemptId &&
        event.data.criterionIndex === criterionIndex,
    )
    .at(-1);
}

function hasLearningPlan(
  criterion: ReviewCriterion | undefined,
): criterion is ReviewCriterionWithPlan {
  return (
    criterion !== undefined &&
    criterion.learningPlan !== undefined &&
    criterion.learningPlan.trim().length > 0
  );
}

function modeOf(criterion: ReviewCriterion): FocusLessonMode {
  return criterion.result === "met" ? "extend" : "reinforce";
}

export function FocusLessonPage() {
  const params = useParams<{
    id: string;
    attemptId: string;
    criterionIndex: string;
  }>();
  const id = params.id ?? "";
  const attemptId = params.attemptId ?? "";
  const criterionIndex = parseCriterionIndex(params.criterionIndex);
  const detail = useCourseDetail(id);
  const attempt = detail.data ? findAttempt(detail.data, attemptId) : undefined;
  const source =
    detail.data && attempt ? attemptSource(detail.data, attempt) : null;
  const backPath = source?.backPath ?? "/";
  const backLabel = source?.backLabel ?? "返回课程列表";

  return (
    <div className="mx-auto max-w-[840px] space-y-6">
      <Link
        to={backPath}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {backLabel}
      </Link>

      {detail.isPending ? (
        <div className="space-y-4">
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
            正在读取针对性学习内容…
          </p>
          <Card aria-hidden="true">
            <CardHeader className="space-y-3">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-4 w-full" />
            </CardHeader>
            <CardContent className="space-y-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-4/5" />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {detail.isError ? (
        <CourseErrorCard
          error={detail.error}
          isFetching={detail.isFetching}
          onRetry={() => {
            void detail.refetch();
          }}
        />
      ) : null}

      {detail.data && attempt === undefined ? (
        <FocusTargetError
          message="找不到对应的评审反馈，可能这条记录已经不存在。"
          backPath="/"
          backLabel="返回课程列表"
        />
      ) : null}

      {detail.data && attempt !== undefined && criterionIndex === null ? (
        <FocusTargetError
          message="这条学习链接没有有效的评分标准编号。"
          backPath={backPath}
          backLabel={backLabel}
        />
      ) : null}

      {detail.data && attempt !== undefined && criterionIndex !== null ? (
        <FocusLessonContent
          key={`${attempt.id}-${criterionIndex}`}
          courseId={id}
          courseTitle={detail.data.course.outline.title}
          unitTitle={sectionTitle(detail.data.course, attempt.unitId)}
          attempt={attempt}
          criterion={attempt.data.review.criteria[criterionIndex]}
          criterionIndex={criterionIndex}
          detail={detail.data}
        />
      ) : null}
    </div>
  );
}

function FocusTargetError({
  message,
  backPath,
  backLabel,
}: {
  readonly message: string;
  readonly backPath: string;
  readonly backLabel: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>无法打开针对性微课</CardTitle>
        <CardDescription>{message}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link to={backPath}>{backLabel}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function FocusLessonContent({
  courseId,
  courseTitle,
  unitTitle,
  attempt,
  criterion,
  criterionIndex,
  detail,
}: {
  readonly courseId: string;
  readonly courseTitle: string;
  readonly unitTitle: string;
  readonly attempt: FocusAttemptEvent;
  readonly criterion: ReviewCriterion | undefined;
  readonly criterionIndex: number;
  readonly detail: CourseDetailResponse;
}) {
  const source = attemptSource(detail, attempt);
  const isTask = attempt.type === "task.attempt";
  const taskName = isTask ? taskTitle(detail, attempt) : null;

  if (criterion === undefined) {
    return (
      <FocusTargetError
        message="找不到这条评审反馈对应的评分标准。"
        backPath={source.backPath}
        backLabel={source.backLabel}
      />
    );
  }

  if (!hasLearningPlan(criterion)) {
    return (
      <FocusTargetError
        message={`这条评审反馈没有学习计划。回到${source.sourceName}重新提交一次后，就可以生成针对性微课。`}
        backPath={source.backPath}
        backLabel={source.backLabel}
      />
    );
  }

  const mode = modeOf(criterion);
  const existing = findFocusLesson(detail, attempt.id, criterionIndex);
  const existingHtml = existing ? detail.rendered[existing.id] ?? "" : "";

  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={mode === "extend" ? "success" : "warning"}>
            {FOCUS_MODE_LABELS[mode]}
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            {courseTitle} · {unitTitle} · {source.sourceName}
            {source.attemptNumber > 0
              ? `（第 ${source.attemptNumber} 次${isTask ? "提交" : "尝试"}）`
              : ""}
          </span>
        </div>
        <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-5xl">
          针对性微课
        </h1>
        <p className="max-w-2xl text-sm leading-[1.9] text-muted-foreground">
          {isTask
            ? "AI 根据你这次设计文档任务的标准、提交内容、评审反馈和当前单元讲解生成，可能会出错；它不是客观验证，小练习也不会自动评分。"
            : "AI 根据你这次自检的标准、作答、评审反馈和当前单元讲解生成，可能会出错；它不是客观验证，小练习也不会自动评分。"}
        </p>
        {isTask && taskName ? (
          <p className="max-w-2xl text-[13px] leading-relaxed text-ink-soft">
            <span className="font-medium text-foreground">任务：</span>
            {taskName}
          </p>
        ) : null}
      </header>

      <section className="grid gap-4 border-y border-border py-6 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-6">
        <div>
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            本次聚焦
          </h2>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">
            这次学习计划对应的评分标准
          </p>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-display text-xl font-semibold leading-snug tracking-tight">
              {criterion.criterion}
            </h3>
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
          <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">
            {criterion.learningPlan}
          </p>
        </div>
      </section>

      {existing ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <p className="eyebrow">阅读 · Lesson</p>
                <CardTitle>微课内容</CardTitle>
                <CardDescription>已保存，可以稍后继续阅读。</CardDescription>
              </div>
              <Badge variant="success">已保存</Badge>
            </div>
          </CardHeader>
          <CardContent>
            <MarkdownContent html={existingHtml} />
          </CardContent>
        </Card>
      ) : (
        <FocusLessonGenerator
          courseId={courseId}
          attemptId={attempt.id}
          criterionIndex={criterionIndex}
          sourceName={source.sourceName}
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="outline">
          <Link to={source.backPath}>
            {isTask ? "回到任务评审" : "回到自检，再试一次"}
          </Link>
        </Button>
      </div>
    </div>
  );
}

function FocusLessonGenerator({
  courseId,
  attemptId,
  criterionIndex,
  sourceName,
}: {
  readonly courseId: string;
  readonly attemptId: string;
  readonly criterionIndex: number;
  readonly sourceName: string;
}) {
  const queryClient = useQueryClient();
  const stream = useTutorStream();
  const autoStartedRef = useRef(false);

  const applyDone = useCallback(
    (payload: DoneStreamPayload) => {
      if (payload.event.type !== "focus.lesson") return;
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(courseId),
        (current) => {
          if (!current) return current;
          const exists = current.activities.some(
            (event) => event.id === payload.event.id,
          );
          return {
            ...current,
            activities: exists
              ? current.activities
              : [...current.activities, payload.event],
            rendered: {
              ...current.rendered,
              [payload.event.id]: payload.html,
            },
          };
        },
      );
    },
    [courseId, queryClient],
  );

  const begin = useCallback(() => {
    autoStartedRef.current = true;
    const body: FocusLessonRequest = {
      attemptId,
      criterionIndex,
    };
    void stream.start({
      path: courseFocusLessonPath(courseId),
      body,
      onDone: applyDone,
    });
  }, [applyDone, attemptId, courseId, criterionIndex, stream.start]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!autoStartedRef.current) begin();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [begin]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">生成 · Lesson</p>
            <CardTitle>微课内容</CardTitle>
            <CardDescription>
              AI 根据这次{sourceName}生成，小练习不会自动评分。
            </CardDescription>
          </div>
          {stream.isStreaming ? (
            <Button type="button" size="sm" variant="outline" onClick={stream.cancel}>
              <Square aria-hidden="true" />
              停止生成
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {stream.isStreaming ? (
          <>
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
              正在生成针对性微课…
            </p>
            <div
              aria-live="polite"
              className="rounded-sm border border-border bg-background/60 p-5 text-sm leading-7 whitespace-pre-wrap break-words"
            >
              {stream.text || "正在思考…"}
            </div>
          </>
        ) : null}

        {stream.status === "idle" ? (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
            正在准备针对性微课…
          </p>
        ) : null}

        {stream.status === "error" ? (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <div className="space-y-1">
              <AlertTitle>微课生成失败</AlertTitle>
              <AlertDescription>
                {stream.error ?? "微课生成失败，请稍后重试。"}
              </AlertDescription>
            </div>
          </Alert>
        ) : null}

        {stream.status === "canceled" ? (
          <p className="text-sm text-muted-foreground">
            已取消生成，当前没有保存任何微课内容。
          </p>
        ) : null}

        {!stream.isStreaming && stream.status !== "idle" ? (
          <Button type="button" onClick={begin}>
            重新生成
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
