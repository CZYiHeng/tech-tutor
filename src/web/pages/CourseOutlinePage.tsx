import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Lock,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { Course } from "../../shared/index.js";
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
import { Skeleton } from "../components/ui/skeleton.js";
import { CourseErrorCard } from "../features/courses/CourseErrorCard.js";
import { OutlineEditor } from "../features/courses/OutlineEditor.js";
import { useCourseDetail } from "../features/courses/hooks.js";
import { courseLearnPath } from "../features/courses/paths.js";
import {
  CONFIDENCE_LABELS,
  LEARNER_LEVEL_LABELS,
  UNIT_KIND_LABELS,
} from "../lib/labels.js";

interface OutlineRouteState {
  readonly justCreated?: boolean;
}

export function CourseOutlinePage() {
  const params = useParams<{ id: string }>();
  const location = useLocation();
  const id = params.id ?? "";
  const detail = useCourseDetail(id);
  const justCreated =
    (location.state as OutlineRouteState | null | undefined)?.justCreated ===
    true;
  const locked = Boolean(
    detail.data &&
      (detail.data.activities.some((event) => event.type !== "glossary") ||
        detail.data.warnings.length > 0),
  );

  return (
    <div className="space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        返回课程列表
      </Link>

      {detail.isPending ? (
        <div className="space-y-4">
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
            正在加载课程大纲…
          </p>
          <Card aria-hidden="true">
            <CardHeader className="space-y-3">
              <div className="flex gap-2">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-5 w-24" />
              </div>
              <Skeleton className="h-9 w-2/3" />
              <Skeleton className="h-4 w-full" />
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full sm:col-span-2" />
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

      {detail.data ? (
        <>
          {justCreated ? (
            <Alert variant="success">
              <CheckCircle2 aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>课程创建成功</AlertTitle>
                <AlertDescription>
                  请确认五单元大纲，按需要调整标题和重点，然后开始学习。
                </AlertDescription>
              </div>
            </Alert>
          ) : null}

          <CourseOutlineHeader course={detail.data.course} />

          {detail.data.warnings.length > 0 ? (
            <Alert variant="warning">
              <TriangleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>课程数据有警告，大纲已锁定</AlertTitle>
                <AlertDescription>
                  {detail.data.warnings.map((warning) => warning.message).join("；")}
                </AlertDescription>
              </div>
            </Alert>
          ) : null}

          {locked ? (
            <ReadOnlyOutline course={detail.data.course} />
          ) : (
            <OutlineEditor course={detail.data.course} />
          )}
        </>
      ) : null}
    </div>
  );
}

function CourseOutlineHeader({ course }: { readonly course: Course }) {
  const { outline, profile } = course;

  return (
    <header className="mb-9">
      <div className="flex flex-wrap items-start justify-between gap-5 border-b border-border pb-8">
        <div className="min-w-0 space-y-3">
          <p className="eyebrow">课程大纲 · Syllabus</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="ink" className="max-w-full">
              {course.technology}
            </Badge>
            <Badge variant="outline">{LEARNER_LEVEL_LABELS[profile.level]}</Badge>
          </div>
          <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-5xl">
            {outline.title}
          </h1>
          <p className="max-w-3xl text-base leading-[1.8] text-ink-soft">
            {outline.oneLine}
          </p>
          {profile.goal ? (
            <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">学习目标：</span>
              {profile.goal}
            </p>
          ) : null}
        </div>
      </div>

      <dl className="grid border-b border-border sm:grid-cols-2 lg:grid-cols-4">
        <div className="border-t border-border py-4 lg:border-l lg:border-border lg:pl-5 lg:first:border-l-0 lg:first:pl-0">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            识别为
          </dt>
          <dd className="mt-2 text-[13px] leading-relaxed text-ink-soft">
            {outline.recognizedAs}
          </dd>
        </div>
        <div className="border-t border-border py-4 lg:border-l lg:border-border lg:pl-5">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            可信度（模型自评）
          </dt>
          <dd className="mt-1 font-display text-2xl font-semibold text-foreground">
            {CONFIDENCE_LABELS[outline.confidence]}
          </dd>
        </div>
        <div className="border-t border-border py-4 lg:border-l lg:border-border lg:pl-5">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            范围
          </dt>
          <dd className="mt-2 whitespace-pre-line text-[13px] leading-relaxed text-ink-soft">
            {outline.scope}
          </dd>
        </div>
        <div className="border-t border-border py-4 lg:border-l lg:border-border lg:pl-5">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            前提假设
          </dt>
          {outline.assumptions.length > 0 ? (
            <dd className="mt-2 text-[13px] leading-relaxed text-ink-soft">
              <ul className="list-disc space-y-1 pl-4">
                {outline.assumptions.map((assumption) => (
                  <li key={assumption}>{assumption}</li>
                ))}
              </ul>
            </dd>
          ) : (
            <dd className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              没有额外假设。
            </dd>
          )}
        </div>
      </dl>
    </header>
  );
}

function ReadOnlyOutline({ course }: { readonly course: Course }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              五单元大纲
            </h2>
            <CardDescription>
              课程已有学习记录，大纲不能再修改。你仍然可以查看这条学习路线。
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              <Lock aria-hidden="true" />
              只读
            </Badge>
            <Button asChild size="sm">
              <Link to={courseLearnPath(course.id, course.progress.currentUnitId)}>
                继续学习
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <ol className="border-t border-border">
          {course.outline.sections.map((section, index) => (
            <li
              key={section.kind}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-border py-5 last:border-b-0"
            >
              <span
                aria-hidden="true"
                className="font-display text-2xl tabular-nums text-clay"
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="min-w-0">
                <Badge variant="outline">{UNIT_KIND_LABELS[section.kind]}</Badge>
                <h3 className="mt-3 font-display text-lg font-semibold tracking-tight">
                  {section.title}
                </h3>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                  {section.focus}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
