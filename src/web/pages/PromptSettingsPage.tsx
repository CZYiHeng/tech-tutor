import { ArrowLeft, ArrowRight, CircleAlert, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import type { PromptSettingSummary } from "../../shared/index.js";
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
import { formatPromptTime } from "../features/prompts/format.js";
import { usePromptSettings } from "../features/prompts/hooks.js";
import { promptEditorPath } from "../features/prompts/paths.js";

export function PromptSettingsPage() {
  const settings = usePromptSettings();

  return (
    <div className="mx-auto max-w-[960px] space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        返回课程列表
      </Link>

      <div className="space-y-2">
        <p className="eyebrow">Prompts</p>
        <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em]">
          提示词控制
        </h1>
        <p className="max-w-2xl text-sm leading-[1.8] text-muted-foreground">
          查看和调整当前生效的 AI 系统提示词。修改保存在本机，只影响之后的新生成；仓库中的默认提示词文件和版本清单不会被改动。
        </p>
      </div>

      {settings.isPending ? <PromptSettingsLoading /> : null}

      {settings.isError ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <AlertTitle>提示词设置读取失败</AlertTitle>
              <AlertDescription>{getErrorMessage(settings.error)}</AlertDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={settings.isFetching}
              onClick={() => {
                void settings.refetch();
              }}
            >
              {settings.isFetching ? (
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
      ) : null}

      {settings.data ? (
        <>
          {settings.data.warning ? (
            <Alert variant="warning">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>提示词设置读取异常</AlertTitle>
                <AlertDescription>{settings.data.warning}</AlertDescription>
              </div>
            </Alert>
          ) : null}

          {settings.data.prompts.length === 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>暂无可管理的提示词</CardTitle>
                <CardDescription>当前没有可编辑的提示词。</CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <div className="space-y-4">
              {settings.data.prompts.map((prompt) => (
                <PromptSettingCard
                  key={`${prompt.id}@${prompt.version}`}
                  prompt={prompt}
                />
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

function PromptSettingsLoading() {
  return (
    <div className="space-y-4">
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        正在读取提示词设置…
      </p>
      {Array.from({ length: 3 }).map((_, index) => (
        <Card key={index} aria-hidden="true">
          <CardHeader className="space-y-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-4 w-3/4" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-9 w-28" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function PromptSettingCard({
  prompt,
}: {
  readonly prompt: PromptSettingSummary;
}) {
  return (
    <Card>
      <CardHeader className="gap-2 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">
              {prompt.id}@{prompt.version}
            </p>
            <CardTitle className="font-display text-2xl font-semibold tracking-tight">
              {prompt.title}
            </CardTitle>
            <CardDescription className="leading-relaxed">
              {prompt.description}
            </CardDescription>
          </div>
          <Badge variant={prompt.isCustom ? "warning" : "outline"}>
            {prompt.isCustom ? "已自定义" : "默认"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
          <p>生效版本：{prompt.effectiveVersion}</p>
          <p>
            历史版本：{prompt.revisionCount}
            {prompt.updatedAt
              ? ` · 最近保存 ${formatPromptTime(prompt.updatedAt)}`
              : ""}
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to={promptEditorPath(prompt.id, prompt.version)}>
            编辑提示词
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
