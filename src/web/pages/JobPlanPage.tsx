import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  JobProblem,
  JobProblemPriority,
} from "../../shared/index.js";
import {
  ApiClientError,
  getErrorMessage,
} from "../api/client.js";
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
import { useCourses } from "../features/courses/hooks.js";
import { courseOutlinePath } from "../features/courses/paths.js";
import {
  useCreateProblemCourse,
  useJobPlan,
} from "../features/job-plans/hooks.js";
import { jobPlansPath } from "../features/job-plans/paths.js";
import {
  formatUpdatedAt,
  JOB_PRIORITY_LABELS,
  LEARNER_LEVEL_LABELS,
} from "../lib/labels.js";

const PRIORITY_BADGE_VARIANTS: Record<
  JobProblemPriority,
  "destructive" | "warning" | "outline"
> = {
  high: "destructive",
  medium: "warning",
  low: "outline",
};

function ProblemCard({
  problem,
  courseId,
  courseMissing,
  generating,
  courseGenerationPending,
  onGenerate,
}: {
  readonly problem: JobProblem;
  readonly courseId: string | null;
  readonly courseMissing: boolean;
  readonly generating: boolean;
  readonly courseGenerationPending: boolean;
  readonly onGenerate: () => void;
}) {
  const hasCourse = courseId !== null && !courseMissing;

  return (
    <article className="rounded-lg border border-border bg-card p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={PRIORITY_BADGE_VARIANTS[problem.priority]}>
          {JOB_PRIORITY_LABELS[problem.priority]}
        </Badge>
        <Badge variant="ink">{problem.primaryTechnology}</Badge>
      </div>

      <h3 className="mt-3 font-display text-xl font-semibold leading-snug tracking-tight">
        {problem.title}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        {problem.description}
      </p>

      <dl className="mt-4 space-y-3 text-sm leading-relaxed">
        <div>
          <dt className="text-[12px] font-semibold text-muted-foreground">
            为什么重要
          </dt>
          <dd className="mt-1">{problem.whyItMatters}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-semibold text-muted-foreground">
            学习目标
          </dt>
          <dd className="mt-1">{problem.learningGoal}</dd>
        </div>
      </dl>

      <div className="mt-4">
        <p className="text-[12px] font-semibold text-muted-foreground">
          涉及技术
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {problem.skills.map((skill) => (
            <Badge key={skill} variant="outline">
              {skill}
            </Badge>
          ))}
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <p className="text-[12px] font-semibold text-muted-foreground">
          岗位描述依据
        </p>
        <ul className="space-y-2">
          {problem.evidence.map((evidence, index) => (
            <li
              key={`${evidence.jobIndex}-${index}`}
              className="rounded-md border-l-2 border-primary/50 bg-muted/40 px-3 py-2 text-[13px] leading-relaxed"
            >
              <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                岗位描述 {evidence.jobIndex + 1}
              </span>
              <span className="whitespace-pre-wrap">{evidence.quote}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {hasCourse && courseId ? (
          <Button asChild size="sm">
            <Link to={courseOutlinePath(courseId)}>
              继续学习
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <>
            {courseMissing ? (
              <p className="text-[13px] text-warning">
                关联课程已删除，可重新生成。
              </p>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={courseMissing ? "outline" : "default"}
              loading={generating}
              disabled={courseGenerationPending}
              onClick={onGenerate}
            >
              {generating ? "正在生成课程…" : "生成课程"}
            </Button>
          </>
        )}
      </div>
    </article>
  );
}

function JobPlanLoading() {
  return (
    <div className="space-y-4">
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        正在加载岗位学习计划…
      </p>
      <Card aria-hidden="true">
        <CardHeader className="space-y-3">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </CardContent>
      </Card>
    </div>
  );
}

export function JobPlanPage() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? "";
  const planQuery = useJobPlan(id);
  const courses = useCourses();
  const courseMutation = useCreateProblemCourse(id);
  const navigate = useNavigate();

  const backLink = (
    <Link
      to={jobPlansPath}
      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      返回岗位列表
    </Link>
  );

  if (planQuery.isPending) {
    return (
      <div className="space-y-6">
        {backLink}
        <JobPlanLoading />
      </div>
    );
  }

  if (planQuery.isError) {
    const notFound =
      planQuery.error instanceof ApiClientError &&
      planQuery.error.code === "job_plan_not_found";
    return (
      <div className="space-y-6">
        {backLink}
        <Card>
          <CardHeader>
            <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight">
              {notFound ? "岗位学习计划不存在" : "无法读取岗位学习计划"}
            </h1>
            <CardDescription>
              {getErrorMessage(planQuery.error)}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {!notFound ? (
              <Button
                type="button"
                variant="outline"
                loading={planQuery.isFetching}
                onClick={() => {
                  void planQuery.refetch();
                }}
              >
                <RefreshCw aria-hidden="true" />
                重试
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link to={jobPlansPath}>返回岗位列表</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const plan = planQuery.data;
  const generatingProblemId = courseMutation.isPending
    ? courseMutation.variables
    : undefined;

  return (
    <div className="space-y-6">
      {backLink}

      <section className="rounded-lg border border-border bg-card p-6 shadow-card">
        <p className="eyebrow">岗位学习计划</p>
        <h1 className="mt-2 font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          {plan.analysis.targetRole}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-soft">
          {plan.analysis.summary}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Badge variant="ink">{LEARNER_LEVEL_LABELS[plan.level]}</Badge>
          <Badge variant="outline">
            {plan.analysis.problems.length} 个问题
          </Badge>
          <Badge variant="outline">
            已生成 {plan.courseLinks.length} 门课程
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            更新于 {formatUpdatedAt(plan.updatedAt)}
          </span>
        </div>
      </section>

      <details className="rounded-lg border border-border bg-card p-4 shadow-card">
        <summary className="cursor-pointer text-sm font-medium">
          查看岗位描述原文（{plan.jobDescriptions.length} 份）
        </summary>
        <div className="mt-3 space-y-3">
          {plan.jobDescriptions.map((text, index) => (
            <div key={index}>
              <h2 className="text-[13px] font-semibold">
                岗位描述 {index + 1}
              </h2>
              <pre className="mt-1 whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 font-sans text-[13px] leading-relaxed">
                {text}
              </pre>
            </div>
          ))}
        </div>
      </details>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">问题清单</p>
          <h2 className="mt-2 font-display text-[1.8rem] font-semibold leading-tight tracking-tight">
            岗位要解决的问题
          </h2>
        </div>
        <p className="text-[13px] text-muted-foreground">
          按推荐学习顺序排列
        </p>
      </div>

      <Alert variant="warning">
        <TriangleAlert aria-hidden="true" />
        <div className="space-y-1">
          <AlertTitle>AI 提取结果</AlertTitle>
          <AlertDescription>
            问题、证据和学习目标由 AI 根据岗位描述提取，可能遗漏或误读；请对照上方岗位描述原文。生成课程后仍按课程大纲和评审标准学习，它们不是客观验证。
          </AlertDescription>
        </div>
      </Alert>

      {courseMutation.isError ? (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden="true" />
          <div className="space-y-1">
            <AlertTitle>生成课程失败</AlertTitle>
            <AlertDescription>
              {getErrorMessage(courseMutation.error)}
            </AlertDescription>
          </div>
        </Alert>
      ) : null}

      <div className="space-y-4">
        {plan.analysis.problems.map((problem) => {
          const link = plan.courseLinks.find(
            (item) => item.problemId === problem.id,
          );
          const courseExists = link
            ? courses.data?.courses.some((course) => course.id === link.courseId)
            : false;
          const courseMissing = Boolean(
            link && courses.data && !courseExists,
          );

          return (
            <ProblemCard
              key={problem.id}
              problem={problem}
              courseId={link?.courseId ?? null}
              courseMissing={courseMissing}
              generating={generatingProblemId === problem.id}
              courseGenerationPending={courseMutation.isPending}
              onGenerate={() => {
                courseMutation.reset();
                courseMutation.mutate(problem.id, {
                  onSuccess: (result) => {
                    navigate(courseOutlinePath(result.course.id), {
                      state: { justCreated: true },
                    });
                  },
                });
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
