import { ArrowRight, MapPin, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Course } from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../components/ui/alert.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog.js";
import {
  LEARNER_LEVEL_LABELS,
  formatUpdatedAt,
  sectionTitle,
} from "../../lib/labels.js";
import { useDeleteCourse } from "./hooks.js";
import { courseOutlinePath } from "./paths.js";

export function CourseCard({
  course,
  index,
}: {
  readonly course: Course;
  readonly index: number;
}) {
  const [open, setOpen] = useState(false);
  const deleteMutation = useDeleteCourse();
  const completedCount = course.progress.completedUnits.length;
  const currentTitle = sectionTitle(course, course.progress.currentUnitId);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) deleteMutation.reset();
  };

  return (
    <>
      <article className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-border py-6 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:items-stretch sm:gap-5">
        <span
          aria-hidden="true"
          className="pt-0.5 font-display text-xl tabular-nums text-clay"
        >
          {String(index + 1).padStart(2, "0")}
        </span>

        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Badge variant="ink" className="max-w-full">
              {course.technology}
            </Badge>
            <Badge variant="outline">
              {LEARNER_LEVEL_LABELS[course.profile.level]}
            </Badge>
          </div>
          <h3 className="m-0 font-display text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
            {course.outline.title}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {course.outline.oneLine}
          </p>
          {course.profile.goal ? (
            <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-ink-soft">
              <span className="font-medium text-foreground">目标：</span>
              {course.profile.goal}
            </p>
          ) : null}
          <div className="mt-4 max-w-[28rem] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-3.5" aria-hidden="true" />
                当前：{currentTitle}
              </span>
              <span>已完成 {completedCount}/5</span>
            </div>
            <div
              role="progressbar"
              aria-label="学习进度"
              aria-valuemin={0}
              aria-valuemax={5}
              aria-valuenow={completedCount}
              aria-valuetext={`已完成 ${completedCount} / 5`}
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${(completedCount / 5) * 100}%` }}
              />
            </div>
          </div>
        </div>

        <div className="col-span-2 flex flex-wrap items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-end sm:justify-between">
          <span className="text-[11px] text-muted-foreground">
            更新于 {formatUpdatedAt(course.updatedAt)}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-[12px] text-destructive hover:bg-destructive/5 hover:text-destructive"
              onClick={() => setOpen(true)}
            >
              <Trash2 aria-hidden="true" />
              删除
            </Button>
            <Button asChild size="sm">
              <Link to={courseOutlinePath(course.id)}>
                继续学习
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </article>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除《{course.outline.title}》？</DialogTitle>
            <DialogDescription>
              这会同时删除该课程的讲解、问答和自检记录。此操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          {deleteMutation.isError ? (
            <Alert variant="destructive">
              <div className="space-y-1">
                <AlertTitle>删除失败</AlertTitle>
                <AlertDescription>
                  {getErrorMessage(deleteMutation.error)}
                </AlertDescription>
              </div>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => handleOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={deleteMutation.isPending}
              onClick={() => {
                deleteMutation.mutate(course.id, {
                  onSuccess: () => setOpen(false),
                });
              }}
            >
              {deleteMutation.isPending ? "正在删除…" : "确认删除"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
