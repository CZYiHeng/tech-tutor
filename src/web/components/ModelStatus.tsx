import { RefreshCw, Settings, TriangleAlert, WifiOff } from "lucide-react";
import { Link } from "react-router-dom";
import { useHealth } from "../features/health.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "./ui/alert.js";
import { Badge } from "./ui/badge.js";
import { Button } from "./ui/button.js";
import { Skeleton } from "./ui/skeleton.js";

export function ModelStatusIndicator() {
  const health = useHealth();

  if (health.isPending) {
    return <Skeleton className="h-6 w-28 rounded-sm" aria-label="正在检查模型状态" />;
  }

  let content;
  if (health.isError) {
    content = (
      <Badge variant="outline">
        <WifiOff aria-hidden="true" />
        模型状态未知
        <Settings aria-hidden="true" className="opacity-60" />
      </Badge>
    );
  } else if (!health.data.configured) {
    content = (
      <Badge variant="warning">
        <TriangleAlert aria-hidden="true" />
        模型未配置
        <Settings aria-hidden="true" className="opacity-60" />
      </Badge>
    );
  } else {
    content = (
      <Badge variant="success" title={health.data.model ?? undefined}>
        <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
        <span className="hidden max-w-[15rem] truncate sm:inline">
          模型已就绪 · {health.data.model}
        </span>
        <span className="sm:hidden">已就绪</span>
        <Settings aria-hidden="true" className="opacity-60" />
      </Badge>
    );
  }

  return (
    <Link
      to="/settings"
      title="打开模型设置"
      className="inline-flex shrink-0 rounded-sm transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {content}
      <span className="sr-only">打开模型设置</span>
    </Link>
  );
}

export function ModelStatusNotice() {
  const health = useHealth();

  if (health.isPending) return null;

  if (health.isError) {
    return (
      <div className="mx-auto w-full max-w-[1200px] px-4 pt-6 sm:px-6 lg:px-8">
        <Alert variant="warning">
          <WifiOff aria-hidden="true" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <AlertTitle>无法读取模型状态</AlertTitle>
              <AlertDescription>
                请确认 TechTutor 服务正在运行，然后重试。课程列表仍可继续使用。
              </AlertDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={health.isFetching}
              onClick={() => {
                void health.refetch();
              }}
            >
              {health.isFetching ? (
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
      </div>
    );
  }

  if (!health.data.configured) {
    return (
      <div className="mx-auto w-full max-w-[1200px] px-4 pt-6 sm:px-6 lg:px-8">
        <Alert variant="warning">
          <TriangleAlert aria-hidden="true" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <AlertTitle>模型尚未配置</AlertTitle>
              <AlertDescription>
                请前往模型设置填写 API 地址和模型。也可以继续使用 .env
                配置；未配置前不能生成课程。
              </AlertDescription>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/settings">
                <Settings aria-hidden="true" />
                配置模型
              </Link>
            </Button>
          </div>
        </Alert>
      </div>
    );
  }

  return null;
}
