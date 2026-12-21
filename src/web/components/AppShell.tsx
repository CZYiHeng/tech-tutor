import { Compass } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ModelStatusIndicator,
  ModelStatusNotice,
} from "./ModelStatus.js";

export function AppShell({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-[68px] w-full max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            aria-label="TechTutor 首页"
            className="group inline-flex shrink-0 items-center gap-2.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className="grid size-9 place-items-center rounded-sm bg-primary text-primary-foreground transition-transform group-hover:-translate-y-0.5">
              <Compass className="size-[18px]" aria-hidden="true" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="font-display text-xl font-semibold tracking-normal">
                TechTutor
              </span>
              <span className="mt-1 hidden text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:block">
                AI 技术导师
              </span>
            </span>
          </Link>
          <div className="flex items-center gap-3 sm:gap-5">
            <Link
              to="/"
              className="hidden text-[13px] text-ink-soft underline-offset-4 transition-colors hover:text-foreground hover:underline md:inline-flex"
            >
              学习路线
            </Link>
            <Link
              to="/jobs"
              className="text-[13px] text-ink-soft underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              岗位
            </Link>
            <Link
              to="/prompts"
              className="text-[13px] text-ink-soft underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              提示词
            </Link>
            <ModelStatusIndicator />
          </div>
        </div>
      </header>

      <ModelStatusNotice />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        {children}
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-1.5 px-4 py-5 text-[11px] leading-relaxed text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>本地运行 · 课程与模型配置保存在你的机器上</p>
          <p>AI 生成内容可能有误，请核对关键结论。</p>
        </div>
      </footer>
    </div>
  );
}
