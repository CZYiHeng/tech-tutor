import { ArrowLeft, CircleAlert, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { getErrorMessage } from "../api/client.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../components/ui/alert.js";
import { Button } from "../components/ui/button.js";
import { Card, CardContent, CardHeader } from "../components/ui/card.js";
import { Skeleton } from "../components/ui/skeleton.js";
import { ModelSettingsForm } from "../features/settings/ModelSettingsForm.js";
import { useModelSettings } from "../features/settings/hooks.js";

export function SettingsPage() {
  const settings = useModelSettings();

  return (
    <div className="mx-auto max-w-[780px] space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        返回课程列表
      </Link>

      <div className="space-y-2">
        <p className="eyebrow">Settings</p>
        <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em]">
          模型设置
        </h1>
        <p className="max-w-2xl text-sm leading-[1.8] text-muted-foreground">
          配置 OpenAI 兼容接口。界面配置优先于 .env，保存后立即对新的生成生效；API
          Key 保存后不会回显。
        </p>
      </div>

      {settings.isPending ? (
        <div className="space-y-4">
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
            正在读取模型设置…
          </p>
          <Card aria-hidden="true">
            <CardHeader className="space-y-3">
              <Skeleton className="h-6 w-36" />
              <Skeleton className="h-4 w-3/4" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {settings.isError ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <AlertTitle>模型设置读取失败</AlertTitle>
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

      {settings.data ? <ModelSettingsForm settings={settings.data} /> : null}
    </div>
  );
}
