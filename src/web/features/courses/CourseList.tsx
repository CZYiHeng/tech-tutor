import { RefreshCw, Route, Search, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { UNIT_KINDS } from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../components/ui/alert.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import { Input } from "../../components/ui/input.js";
import { Skeleton } from "../../components/ui/skeleton.js";
import { CourseCard } from "./CourseCard.js";
import { useCourses } from "./hooks.js";

const DEFAULT_VISIBLE_COUNT = 5;

type CourseStatusFilter = "all" | "in-progress" | "completed";

const STATUS_FILTERS: readonly {
  readonly value: CourseStatusFilter;
  readonly label: string;
}[] = [
  { value: "all", label: "全部" },
  { value: "in-progress", label: "进行中" },
  { value: "completed", label: "已完成" },
];

function CourseCardSkeleton() {
  return (
    <div className="border-b border-border py-6">
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 sm:gap-5">
        <Skeleton className="h-7 w-7" />
        <div className="space-y-3">
          <div className="flex gap-2">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-5 w-20" />
          </div>
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-1 w-3/5" />
        </div>
      </div>
    </div>
  );
}

function CourseListHeading({
  description,
  count,
}: {
  readonly description: string;
  readonly count?: number;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow">你的学习路线</p>
        <h2
          id="course-list-heading"
          className="mt-2 font-display text-[1.8rem] font-semibold leading-tight tracking-tight"
        >
          我的学习路线
        </h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
          {description}
        </p>
      </div>
      {count !== undefined ? (
        <Badge variant="outline" aria-label={`共 ${count} 门课程`}>
          {count} 门课程
        </Badge>
      ) : null}
    </div>
  );
}

export function CourseList() {
  const courses = useCourses();
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState<CourseStatusFilter>("all");
  const [expanded, setExpanded] = useState(false);

  if (courses.isPending) {
    return (
      <section
        aria-labelledby="course-list-heading"
        className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
      >
        <CourseListHeading description="正在读取已保存的课程…" />
        <div className="border-t border-border">
          <CourseCardSkeleton />
          <CourseCardSkeleton />
        </div>
      </section>
    );
  }

  if (courses.isError) {
    return (
      <section
        aria-labelledby="course-list-heading"
        className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
      >
        <CourseListHeading description="课程列表暂时无法读取。" />
        <Alert variant="destructive">
          <TriangleAlert aria-hidden="true" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <AlertTitle>课程列表加载失败</AlertTitle>
              <AlertDescription>{getErrorMessage(courses.error)}</AlertDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={courses.isFetching}
              onClick={() => {
                void courses.refetch();
              }}
            >
              {courses.isFetching ? (
                "正在重试…"
              ) : (
                <>
                  <RefreshCw aria-hidden="true" />
                  重试
                </>
              )}
            </Button>
          </div>
        </Alert>
      </section>
    );
  }

  const { courses: items, warnings } = courses.data;
  const query = searchText.trim().toLowerCase();
  const filteredItems = items.filter((course) => {
    const completedCount = course.progress.completedUnits.length;
    if (
      statusFilter === "in-progress" &&
      completedCount >= UNIT_KINDS.length
    ) {
      return false;
    }
    if (statusFilter === "completed" && completedCount < UNIT_KINDS.length) {
      return false;
    }
    if (query.length === 0) return true;
    return [course.outline.title, course.technology, course.outline.oneLine].some(
      (text) => text.toLowerCase().includes(query),
    );
  });
  const isFiltering = query.length > 0 || statusFilter !== "all";
  const visibleItems = expanded
    ? filteredItems
    : filteredItems.slice(0, DEFAULT_VISIBLE_COUNT);

  return (
    <section
      aria-labelledby="course-list-heading"
      className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
    >
      <CourseListHeading
        description="继续上次的进度，或删除不再需要的课程。"
        count={items.length}
      />

      {warnings.length > 0 ? (
        <Alert variant="warning">
          <TriangleAlert aria-hidden="true" />
          <div className="space-y-1">
            <AlertTitle>发现 {warnings.length} 条数据警告</AlertTitle>
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-4">
                {warnings.map((warning, index) => (
                  <li key={`${warning.code}-${warning.file}-${warning.line ?? 0}-${index}`}>
                    {warning.message}
                    {warning.line ? `（第 ${warning.line} 行）` : ""}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </div>
        </Alert>
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/40 px-6 py-12 text-center">
          <div className="flex flex-col items-center gap-3">
            <span className="grid size-12 place-items-center rounded-sm border border-border bg-muted/60 text-primary">
              <Route className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-semibold">还没有课程</h3>
              <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
                从创建表单开始第一门课。课程大纲生成后会保存在本机，并出现在这里。
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <label htmlFor="course-search" className="sr-only">
                搜索课程
              </label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="course-search"
                type="search"
                value={searchText}
                placeholder="搜索标题、技术名或简介"
                className="pl-9"
                onChange={(event) => {
                  setSearchText(event.target.value);
                  setExpanded(false);
                }}
              />
            </div>
            <div
              role="group"
              aria-label="按学习状态筛选"
              className="flex flex-wrap items-center gap-1.5"
            >
              {STATUS_FILTERS.map(({ value, label }) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={statusFilter === value ? "default" : "outline"}
                  aria-pressed={statusFilter === value}
                  onClick={() => {
                    setStatusFilter(value);
                    setExpanded(false);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          {isFiltering && filteredItems.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
              <span>找到 {filteredItems.length} 门课程</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchText("");
                  setStatusFilter("all");
                  setExpanded(false);
                }}
              >
                <X aria-hidden="true" />
                清除筛选
              </Button>
            </div>
          ) : null}

          {filteredItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/40 px-6 py-10 text-center">
              <p className="text-sm leading-relaxed text-muted-foreground">
                没有匹配的课程。试试其他关键词或状态。
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setSearchText("");
                  setStatusFilter("all");
                  setExpanded(false);
                }}
              >
                <X aria-hidden="true" />
                清除筛选
              </Button>
            </div>
          ) : (
            <>
              <div id="course-items" className="border-t border-border">
                {visibleItems.map((course, index) => (
                  <CourseCard key={course.id} course={course} index={index} />
                ))}
              </div>
              {filteredItems.length > DEFAULT_VISIBLE_COUNT ? (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-expanded={expanded}
                    aria-controls="course-items"
                    onClick={() => setExpanded((current) => !current)}
                  >
                    {expanded
                      ? `收起（只显示前 ${DEFAULT_VISIBLE_COUNT} 门）`
                      : `展开全部（共 ${filteredItems.length} 门）`}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </section>
  );
}
