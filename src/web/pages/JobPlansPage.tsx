import { JobPlanForm } from "../features/job-plans/JobPlanForm.js";
import { JobPlanList } from "../features/job-plans/JobPlanList.js";

export function JobPlansPage() {
  return (
    <div className="space-y-10">
      <section>
        <p className="eyebrow">岗位学习</p>
        <h1 className="mt-3 max-w-3xl text-balance font-display text-4xl font-bold leading-[1.1] tracking-[-0.03em] sm:text-5xl">
          从岗位描述开始学习
        </h1>
        <p className="mt-4 max-w-3xl text-base leading-[1.9] text-muted-foreground">
          粘贴招聘软件上的岗位描述，TechTutor 会提炼这个岗位需要解决的问题，并给出每个问题的学习目标。
          你可以按问题生成课程，再进入现有的五单元学习路线。
        </p>
      </section>

      <div className="grid gap-10 border-t border-border pt-11 lg:grid-cols-[22.5rem_minmax(0,1fr)] lg:items-start lg:gap-16">
        <div className="lg:sticky lg:top-28">
          <JobPlanForm />
        </div>
        <JobPlanList />
      </div>
    </div>
  );
}
