import {
  ArrowRight,
  Briefcase,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { JobPlanSummary } from "../../../shared/index.js";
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
import { Skeleton } from "../../components/ui/skeleton.js";
import { formatUpdatedAt, LEARNER_LEVEL_LABELS } from "../../lib/labels.js";
import { useDeleteJobPlan, useJobPlans } from "./hooks.js";
import { jobPlanPath } from "./paths.js";

function JobPlanSkeleton() {
  return (
    <div className="border-b border-border py-6">
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 sm:gap-5">
        <Skeleton className="h-7 w-7" />
        <div className="space-y-3">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      </div>
    </div>
  );
}

function JobPlanCard({
  plan,
  index,
}: {
  readonly plan: JobPlanSummary;
  readonly index: number;
}) {
  const [open, setOpen] = useState(false);
  const deleteMutation = useDeleteJobPlan();

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) deleteMutation.reset();
  };

  return (
    <>
      <article className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-border py-6 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:gap-5">
        <span
          aria-hidden="true"
          className="pt-0.5 font-display text-xl tabular-nums text-clay"
        >
          {String(index + 1).padStart(2, "0")}
        </span>
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Badge variant="ink">{LEARNER_LEVEL_LABELS[plan.level]}</Badge>
            <Badge variant="outline">{plan.problemCount} 个问题</Badge>
            {plan.linkedCourseCount > 0 ? (
              <Badge variant="success">
                已生成 {plan.linkedCourseCount} 门课程
              </Badge>
            ) : null}
          </div>
          <h3 className="m-0 font-display text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
            {plan.targetRole}
          </h3>
          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {plan.summary}
          </p>
        </div>
        <div className="col-span-2 flex flex-wrap items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-end sm:justify-between">
          <span className="text-[11px] text-muted-foreground">
            更新于 {formatUpdatedAt(plan.updatedAt)}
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
              <Link to={jobPlanPath(plan.id)}>
                查看问题
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </article>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除《{plan.targetRole}》？</DialogTitle>
            <DialogDescription>
              这只会删除岗位学习计划，不会删除已生成的课程。此操作无法撤销。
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
                deleteMutation.mutate(plan.id, {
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

export function JobPlanList() {
  const plans = useJobPlans();

  if (plans.isPending) {
    return (
      <section
        aria-labelledby="job-plan-list-heading"
        className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
      >
        <div>
          <p className="eyebrow">你的岗位计划</p>
          <h2
            id="job-plan-list-heading"
            className="mt-2 font-display text-[1.8rem] font-semibold leading-tight tracking-tight"
          >
            我的岗位计划
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            正在读取岗位计划…
          </p>
        </div>
        <div className="border-t border-border">
          <JobPlanSkeleton />
          <JobPlanSkeleton />
        </div>
      </section>
    );
  }

  if (plans.isError) {
    return (
      <section
        aria-labelledby="job-plan-list-heading"
        className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
      >
        <div>
          <p className="eyebrow">你的岗位计划</p>
          <h2
            id="job-plan-list-heading"
            className="mt-2 font-display text-[1.8rem] font-semibold leading-tight tracking-tight"
          >
            我的岗位计划
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            岗位计划列表暂时无法读取。
          </p>
        </div>
        <Alert variant="destructive">
          <TriangleAlert aria-hidden="true" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <AlertTitle>岗位计划加载失败</AlertTitle>
              <AlertDescription>{getErrorMessage(plans.error)}</AlertDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={plans.isFetching}
              onClick={() => {
                void plans.refetch();
              }}
            >
              {plans.isFetching ? (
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

  const { plans: items, warnings } = plans.data;

  return (
    <section
      aria-labelledby="job-plan-list-heading"
      className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">你的岗位计划</p>
          <h2
            id="job-plan-list-heading"
            className="mt-2 font-display text-[1.8rem] font-semibold leading-tight tracking-tight"
          >
            我的岗位计划
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            查看岗位要解决的问题，或删除不再需要的岗位计划。
          </p>
        </div>
        <Badge variant="outline" aria-label={`共 ${items.length} 个岗位计划`}>
          {items.length} 个计划
        </Badge>
      </div>

      {warnings.length > 0 ? (
        <Alert variant="warning">
          <TriangleAlert aria-hidden="true" />
          <div className="space-y-1">
            <AlertTitle>发现 {warnings.length} 条数据警告</AlertTitle>
            <AlertDescription>
              <ul className="list-disc space-y-1 pl-4">
                {warnings.map((warning, index) => (
                  <li key={`${warning.code}-${warning.file}-${index}`}>
                    {warning.message}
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
              <Briefcase className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-semibold">
                还没有岗位学习计划
              </h3>
              <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
                从左侧粘贴一份岗位描述，先生成问题清单，再按问题生成课程。
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="border-t border-border">
          {items.map((plan, index) => (
            <JobPlanCard key={plan.id} plan={plan} index={index} />
          ))}
        </div>
      )}
    </section>
  );
}
