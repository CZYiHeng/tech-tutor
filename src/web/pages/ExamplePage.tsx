import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleAlert, RefreshCw, Square } from "lucide-react";
import { useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import type {
  ClientLearningEvent,
  CourseDetailResponse,
  UnitKind,
} from "../../shared/index.js";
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
  courseExampleApiPath,
  courseLearnPath,
  courseTaskPath,
} from "../features/courses/paths.js";
import {
  useTutorStream,
  type DoneStreamPayload,
} from "../features/learning/useTutorStream.js";
import { isUnitKind, sectionTitle } from "../lib/labels.js";

type UnitEvent = Extract<ClientLearningEvent, { unitId: UnitKind }>;
type TaskDefinitionEvent = Extract<
  ClientLearningEvent,
  { type: "task.definition" }
>;
type TaskAttemptEvent = Extract<ClientLearningEvent, { type: "task.attempt" }>;
type ExampleEvent = Extract<ClientLearningEvent, { type: "example" }>;

function unitEventsOf(
  detail: CourseDetailResponse,
  unitKind: UnitKind,
): UnitEvent[] {
  return detail.activities.filter(
    (event): event is UnitEvent =>
      "unitId" in event && event.unitId === unitKind,
  );
}

export function ExamplePage() {
  const params = useParams<{ id: string; kind: string }>();
  const id = params.id ?? "";
  const unitKind = isUnitKind(params.kind ?? null)
    ? (params.kind as UnitKind)
    : null;
  const detail = useCourseDetail(id);
  const backPath = unitKind ? courseLearnPath(id, unitKind) : "/";

  return (
    <div className="mx-auto max-w-[840px] space-y-6">
      <Link
        to={backPath}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {unitKind ? "返回本单元" : "返回课程列表"}
      </Link>

      {detail.isPending ? (
        <div className="space-y-4">
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
            正在读取示例学习内容…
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

      {detail.data && unitKind === null ? (
        <Card>
          <CardHeader>
            <CardTitle>无法打开示例学习</CardTitle>
            <CardDescription>这个链接没有有效的单元类型。</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to="/">返回课程列表</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {detail.data && unitKind !== null ? (
        <ExampleContent
          key={unitKind}
          courseId={id}
          unitKind={unitKind}
          detail={detail.data}
        />
      ) : null}
    </div>
  );
}

function ExampleContent({
  courseId,
  unitKind,
  detail,
}: {
  readonly courseId: string;
  readonly unitKind: UnitKind;
  readonly detail: CourseDetailResponse;
}) {
  const unitEvents = unitEventsOf(detail, unitKind);
  const taskDefinition = unitEvents
    .filter(
      (event): event is TaskDefinitionEvent =>
        event.type === "task.definition",
    )
    .at(-1);
  const taskAttempted =
    taskDefinition !== undefined &&
    unitEvents.some(
      (event): event is TaskAttemptEvent =>
        event.type === "task.attempt" &&
        event.data.taskId === taskDefinition.data.taskId,
    );
  const example = taskDefinition
    ? unitEvents
        .filter(
          (event): event is ExampleEvent =>
            event.type === "example" &&
            event.data.taskId === taskDefinition.data.taskId,
        )
        .at(-1)
    : undefined;
  const section = detail.course.outline.sections.find(
    (item) => item.kind === unitKind,
  );
  const unitTitle = sectionTitle(detail.course, unitKind);
  const learnPath = courseLearnPath(courseId, unitKind);

  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">对照学习</Badge>
          <span className="text-[11px] text-muted-foreground">
            {detail.course.outline.title} · {unitTitle}
          </span>
        </div>
        <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-5xl">
          示例学习
        </h1>
        <p className="max-w-2xl text-sm leading-[1.9] text-muted-foreground">
          AI 根据当前单元讲解和设计文档任务生成完整示例，供对照学习；内容可能会出错，不是客观验证。
        </p>
      </header>

      {section ? (
        <section className="grid gap-4 border-y border-border py-6 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-6">
          <div>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              本单元重点
            </h2>
          </div>
          <p className="text-[13px] leading-relaxed text-ink-soft">
            {section.focus}
          </p>
        </section>
      ) : null}

      {!taskDefinition ? (
        <Card>
          <CardHeader>
            <CardTitle>还没有设计文档任务</CardTitle>
            <CardDescription>
              示例围绕当前单元的设计文档任务生成。请先生成一份任务，提交一次后再来对照学习。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link to={courseTaskPath(courseId, unitKind)}>
                进入设计文档任务
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <TaskSummary courseId={courseId} unitKind={unitKind} task={taskDefinition} />
          {!taskAttempted ? (
            <Card>
              <CardHeader>
                <CardTitle>先提交一次设计文档</CardTitle>
                <CardDescription>
                  示例用于对照你自己的任务尝试。先提交一次设计文档并查看评审，再回来生成示例。
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline">
                  <Link to={courseTaskPath(courseId, unitKind)}>
                    进入设计文档任务
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ) : example ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <p className="eyebrow">阅读 · Example</p>
                    <CardTitle>示例内容</CardTitle>
                    <CardDescription>
                      已保存，可以稍后继续对照阅读。
                    </CardDescription>
                  </div>
                  <Badge variant="success">已保存</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <MarkdownContent html={detail.rendered[example.id] ?? ""} />
              </CardContent>
            </Card>
          ) : (
            <ExampleGenerator courseId={courseId} unitKind={unitKind} />
          )}
        </>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="outline">
          <Link to={learnPath}>返回本单元</Link>
        </Button>
      </div>
    </div>
  );
}

function TaskSummary({
  courseId,
  unitKind,
  task,
}: {
  readonly courseId: string;
  readonly unitKind: UnitKind;
  readonly task: TaskDefinitionEvent;
}) {
  return (
    <Card>
      <CardHeader>
        <p className="eyebrow">任务 · Task</p>
        <CardTitle className="font-display text-xl font-semibold leading-snug tracking-tight">
          {task.data.title}
        </CardTitle>
        <CardDescription className="leading-relaxed">
          {task.data.goal}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="whitespace-pre-wrap leading-relaxed">
          <span className="font-medium text-foreground">交付物：</span>
          {task.data.deliverable}
        </p>
        <div>
          <p className="mb-1.5 text-[11px] text-muted-foreground">评分标准</p>
          <ol className="list-decimal space-y-1 pl-5 leading-relaxed">
            {task.data.criteria.map((criterion, index) => (
              <li key={index}>{criterion}</li>
            ))}
          </ol>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to={courseTaskPath(courseId, unitKind)}>
            查看设计文档任务
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function ExampleGenerator({
  courseId,
  unitKind,
}: {
  readonly courseId: string;
  readonly unitKind: UnitKind;
}) {
  const queryClient = useQueryClient();
  const stream = useTutorStream();

  const applyDone = useCallback(
    (payload: DoneStreamPayload) => {
      if (payload.event.type !== "example") return;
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
    void stream.start({
      path: courseExampleApiPath(courseId, unitKind),
      onDone: applyDone,
    });
  }, [applyDone, courseId, unitKind, stream.start]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">生成 · Example</p>
            <CardTitle>示例内容</CardTitle>
            <CardDescription>
              点击后由 AI 根据当前单元讲解和任务生成，内容会保存到本课程。
            </CardDescription>
          </div>
          {stream.isStreaming ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={stream.cancel}
            >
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
              正在生成示例…
            </p>
            <div
              aria-live="polite"
              className="rounded-sm border border-border bg-background/60 p-5 text-sm leading-7 whitespace-pre-wrap break-words"
            >
              {stream.text || "正在思考…"}
            </div>
          </>
        ) : null}

        {stream.status === "error" ? (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <div className="space-y-1">
              <AlertTitle>示例生成失败</AlertTitle>
              <AlertDescription>
                {stream.error ?? "示例生成失败，请稍后重试。"}
              </AlertDescription>
            </div>
          </Alert>
        ) : null}

        {stream.status === "canceled" ? (
          <p className="text-sm text-muted-foreground">
            已取消生成，当前没有保存任何示例内容。
          </p>
        ) : null}

        {!stream.isStreaming ? (
          <Button type="button" onClick={begin}>
            {stream.status === "idle" ? "生成示例" : "重试"}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
