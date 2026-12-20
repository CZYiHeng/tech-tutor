import { ArrowLeft, BookOpen, CircleAlert, RefreshCw } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import type { ClientLearningEvent, Course } from "../../shared/index.js";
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
import { CourseErrorCard } from "../features/courses/CourseErrorCard.js";
import {
  useCourseDetail,
  useGenerateGlossary,
} from "../features/courses/hooks.js";
import { courseLearnPath } from "../features/courses/paths.js";
import { formatUpdatedAt } from "../lib/labels.js";

type GlossaryEvent = Extract<ClientLearningEvent, { type: "glossary" }>;

const tableHeadCellClass =
  "px-4 py-3 font-display text-xs font-semibold tracking-[0.08em] text-ink-soft";

function findLatestGlossary(
  activities: readonly ClientLearningEvent[],
): GlossaryEvent | undefined {
  return activities
    .filter((event): event is GlossaryEvent => event.type === "glossary")
    .at(-1);
}

export function GlossaryPage() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? "";
  const detail = useCourseDetail(id);
  const generate = useGenerateGlossary(id);
  const syncStartedFor = useRef<string | null>(null);
  const backPath = detail.data
    ? courseLearnPath(id, detail.data.course.progress.currentUnitId)
    : "/";
  const backLabel = detail.data ? "返回学习" : "返回课程列表";

  useEffect(() => {
    if (!detail.data) return;
    if (syncStartedFor.current === id) return;
    syncStartedFor.current = id;
    generate.mutate(false);
  }, [detail.data, generate, id]);

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <Link
        to={backPath}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {backLabel}
      </Link>

      {detail.isPending ? <GlossaryLoading /> : null}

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
        <GlossaryContent
          course={detail.data.course}
          glossary={findLatestGlossary(detail.data.activities)}
          isGenerating={generate.isPending}
          error={generate.isError ? generate.error : null}
          onGenerate={(regenerate) => generate.mutate(regenerate)}
        />
      ) : null}
    </div>
  );
}

function GlossaryLoading() {
  return (
    <div className="space-y-4">
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        正在读取关键词表…
      </p>
      <div className="space-y-6" aria-hidden="true">
        <div className="space-y-3">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-10 w-1/2" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>
        <Card>
          <CardContent className="space-y-3 p-6">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-4/5" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function GlossaryContent({
  course,
  glossary,
  isGenerating,
  error,
  onGenerate,
}: {
  readonly course: Course;
  readonly glossary: GlossaryEvent | undefined;
  readonly isGenerating: boolean;
  readonly error: unknown;
  readonly onGenerate: (regenerate: boolean) => void;
}) {
  const errorAlert =
    error !== null ? (
      <Alert variant="destructive">
        <CircleAlert aria-hidden="true" />
        <div className="space-y-1">
          <AlertTitle>关键词表生成失败</AlertTitle>
          <AlertDescription>{getErrorMessage(error)}</AlertDescription>
        </div>
      </Alert>
    ) : null;

  return (
    <div className="space-y-7">
      <header className="space-y-2">
        <p className="eyebrow">课程关键词表 · Glossary</p>
        <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-4xl">
          关键词表
        </h1>
        <p className="text-sm text-ink-soft">{course.outline.title}</p>
        <p className="max-w-2xl text-sm leading-[1.9] text-muted-foreground">
          把课程中的关键概念和工具放在一处，按概念释义、主要作用和解决的问题整理。
        </p>
      </header>

      {glossary ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                共 {glossary.data.terms.length} 个关键词
              </Badge>
              <span className="text-[11px] text-muted-foreground">
                生成于 {formatUpdatedAt(glossary.at)}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={isGenerating}
              onClick={() => {
                onGenerate(true);
              }}
            >
              重新生成
            </Button>
          </div>

          {errorAlert}

          {isGenerating ? (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
              正在检查关键词表更新…
            </p>
          ) : (
            <p className="text-xs leading-relaxed text-muted-foreground">
              打开本页时会自动检查大纲和讲解更新，也可以手动重新生成。
            </p>
          )}

          <p className="text-[11px] leading-relaxed text-muted-foreground sm:hidden">
            表格可左右滑动查看完整内容。
          </p>

          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table
                  aria-label="课程关键词表"
                  className="w-full min-w-[52rem] border-collapse text-left"
                >
                  <thead>
                    <tr className="border-b border-line-strong bg-muted/60">
                      <th
                        scope="col"
                        className={`w-[15%] ${tableHeadCellClass}`}
                      >
                        核心术语
                      </th>
                      <th
                        scope="col"
                        className={`w-[27%] ${tableHeadCellClass}`}
                      >
                        概念释义
                      </th>
                      <th
                        scope="col"
                        className={`w-[27%] ${tableHeadCellClass}`}
                      >
                        主要作用
                      </th>
                      <th
                        scope="col"
                        className={`w-[31%] ${tableHeadCellClass}`}
                      >
                        解决的问题
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {glossary.data.terms.map((term, index) => (
                      <tr
                        key={`${term.term}-${index}`}
                        className="border-b border-border last:border-b-0"
                      >
                        <th
                          scope="row"
                          className="px-4 py-4 text-left align-top text-sm font-semibold leading-relaxed text-foreground"
                        >
                          {term.term}
                        </th>
                        <td className="px-4 py-4 align-top text-[13px] leading-relaxed text-muted-foreground">
                          {term.definition}
                        </td>
                        <td className="px-4 py-4 align-top text-[13px] leading-relaxed text-muted-foreground">
                          {term.role}
                        </td>
                        <td className="px-4 py-4 align-top text-[13px] leading-relaxed text-muted-foreground">
                          {term.problem}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <p className="text-xs leading-relaxed text-muted-foreground">
            关键词表由 AI 根据课程大纲和当前讲解整理，可能出错；请结合课程内容核对。
          </p>
        </>
      ) : (
        <Card>
          <CardHeader className="gap-2 pb-4">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-sm border border-border bg-muted/60 text-primary">
                <BookOpen className="size-5" aria-hidden="true" />
              </span>
              <div className="space-y-1.5">
                <CardTitle>课程关键词表</CardTitle>
                <CardDescription>
                  打开页面时会自动检查大纲和讲解，按概念释义、主要作用和解决的问题整理出最新关键词表。
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {errorAlert}
            {isGenerating || error === null ? (
              <p
                role="status"
                className="flex items-center gap-2 text-sm text-muted-foreground"
              >
                <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
                正在整理关键词表…
              </p>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  onGenerate(false);
                }}
              >
                重试
              </Button>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">
              首次生成或需要刷新时会调用当前模型，可能需要一些时间。
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
