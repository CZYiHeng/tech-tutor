import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { CreateCourseForm } from "../features/courses/CreateCourseForm.js";
import { CourseList } from "../features/courses/CourseList.js";
import { UNIT_KINDS } from "../../shared/index.js";
import { UNIT_KIND_LABELS } from "../lib/labels.js";

export function HomePage() {
  return (
    <div>
      <section className="grid gap-10 pb-12 pt-2 lg:grid-cols-[minmax(0,1fr)_18.75rem] lg:items-end">
        <div>
          <p className="eyebrow">AI 技术导师</p>
          <h1 className="mt-5 max-w-3xl text-balance font-display text-4xl font-bold leading-[1.08] tracking-[-0.03em] sm:text-5xl lg:text-[4.1rem]">
            把技术学到<em className="not-italic text-clay">能判断</em>，
            <br className="hidden sm:block" />
            而不是只听完。
          </h1>
          <p className="mt-5 max-w-3xl text-base leading-[1.9] text-muted-foreground">
            输入想学的技术，TechTutor 会按问题、模型、机制、实现和边界生成一条学习路线。
            你可以边读边追问，也可以选择自检，把理解讲清楚。
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium tracking-wide text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              五单元学习路线
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              随时追问
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              自检可选
            </span>
          </div>
          <div className="mt-5">
            <Link
              to="/jobs"
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary underline-offset-4 hover:underline"
            >
              从岗位描述生成学习路线
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <aside
          aria-label="五单元学习路线"
          className="hidden rounded-lg border border-border bg-card p-5 shadow-card lg:block"
        >
          <p className="eyebrow">一条完整的学习路线</p>
          <ol className="mt-3">
            {UNIT_KINDS.map((kind, index) => (
              <li
                key={kind}
                className="grid grid-cols-[2.125rem_minmax(0,1fr)] items-baseline gap-3 border-b border-border py-2.5 last:border-b-0"
              >
                <span className="font-display text-[15px] tabular-nums text-clay">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="text-sm font-medium">{UNIT_KIND_LABELS[kind]}</span>
              </li>
            ))}
          </ol>
        </aside>
      </section>

      <div className="grid gap-10 border-t border-border pt-11 lg:grid-cols-[22.5rem_minmax(0,1fr)] lg:items-start lg:gap-16">
        <div className="lg:sticky lg:top-28">
          <CreateCourseForm />
        </div>
        <CourseList />
      </div>
    </div>
  );
}
