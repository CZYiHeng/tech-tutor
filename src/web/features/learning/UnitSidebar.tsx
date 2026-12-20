import { ArrowUpRight, BookOpen, CheckCircle2, Download } from "lucide-react";
import { Link } from "react-router-dom";
import type {
  Course,
  CourseProgressView,
  UnitKind,
} from "../../../shared/index.js";
import { Badge } from "../../components/ui/badge.js";
import { cn } from "../../lib/utils.js";
import {
  courseGlossaryPath,
  courseExportPath,
  courseOutlinePath,
} from "../courses/paths.js";
import {
  CHECK_STATUS_LABELS,
  UNIT_KIND_LABELS,
  taskStatusText,
} from "../../lib/labels.js";

export function UnitSidebar({
  course,
  selected,
  progress,
  disabled,
  onSelect,
}: {
  readonly course: Course;
  readonly selected: UnitKind;
  readonly progress: CourseProgressView;
  readonly disabled: boolean;
  readonly onSelect: (kind: UnitKind) => void;
}) {
  const completedCount = course.progress.completedUnits.length;

  return (
    <aside className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-card lg:sticky lg:top-28">
      <div>
        <p className="eyebrow">正在学习</p>
        <h2 className="mt-2 font-display text-xl font-semibold leading-snug tracking-tight">
          {course.outline.title}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">{course.technology}</p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">学习进度</p>
          <Badge variant="outline">{completedCount}/5</Badge>
        </div>
        <div
          aria-hidden="true"
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${(completedCount / 5) * 100}%` }}
          />
        </div>
      </div>

      <nav aria-label="课程单元">
        <div className="relative">
          <span
            aria-hidden="true"
            className="absolute left-[19px] top-3 bottom-3 hidden w-px bg-border lg:block"
          />
          <ol className="grid gap-1 sm:grid-cols-2 lg:block">
            {course.outline.sections.map((section, index) => {
              const isSelected = section.kind === selected;
              const unitProgress = progress.units.find(
                (unit) => unit.unitId === section.kind,
              );
              const explained =
                unitProgress?.explanationAvailable ?? false;
              const completed = unitProgress?.completed ?? false;
              const checkLabel =
                unitProgress?.checkStatus === "attempted"
                  ? `${CHECK_STATUS_LABELS.attempted}（${unitProgress.attemptCount} 次）`
                  : CHECK_STATUS_LABELS[
                      unitProgress?.checkStatus ?? "not_started"
                    ];
              return (
                <li key={section.kind} className="relative">
                  <button
                    type="button"
                    aria-current={isSelected ? "page" : undefined}
                    disabled={disabled}
                    onClick={() => onSelect(section.kind)}
                    className={cn(
                      "grid w-full grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-3 rounded-sm border-l-2 px-1.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                      isSelected
                        ? "border-l-primary bg-accent text-accent-foreground"
                        : "border-l-transparent hover:bg-muted/60",
                    )}
                  >
                    <span
                      className={cn(
                        "relative z-10 mt-0.5 grid size-[27px] place-items-center rounded-full border font-display text-[11px] tabular-nums",
                        isSelected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground",
                      )}
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                        {UNIT_KIND_LABELS[section.kind]}
                      </span>
                      <span className="mt-0.5 block text-[13px] font-semibold leading-snug">
                        {section.title}
                      </span>
                      <span className="mt-1 block text-[10.5px] leading-snug text-muted-foreground">
                        自检：{checkLabel}
                      </span>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-muted-foreground">
                        任务：
                        {taskStatusText(
                          unitProgress?.taskStatus ?? "not_started",
                          unitProgress?.taskAttemptCount ?? 0,
                        )}
                      </span>
                    </span>
                    <span className="mt-0.5 flex shrink-0 flex-col items-end gap-1">
                      {completed ? (
                        <span className="text-success">
                          <CheckCircle2
                            className="size-4"
                            aria-hidden="true"
                          />
                          <span className="sr-only">已完成</span>
                        </span>
                      ) : null}
                      {explained ? (
                        <span className="text-muted-foreground">
                          <BookOpen
                            className="size-3.5"
                            aria-hidden="true"
                          />
                          <span className="sr-only">已有讲解</span>
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </nav>

      <div className="space-y-2 border-t border-border pt-4">
        <Link
          to={courseOutlinePath(course.id)}
          className="flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-primary"
        >
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
          查看课程大纲
        </Link>
        <Link
          to={courseGlossaryPath(course.id)}
          className="flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-primary"
        >
          <BookOpen className="size-3.5" aria-hidden="true" />
          查看关键词表
        </Link>
        <a
          href={courseExportPath(course.id)}
          download
          className="flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-primary"
        >
          <Download className="size-3.5" aria-hidden="true" />
          导出 Markdown
        </a>
      </div>
    </aside>
  );
}
