import { CircleAlert, Play, Square } from "lucide-react";
import type {
  ClientLearningEvent,
  UnitKind,
} from "../../../shared/index.js";
import { MarkdownContent } from "../../components/MarkdownContent.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../components/ui/alert.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "../../components/ui/card.js";
import { courseExplanationPath } from "../courses/paths.js";
import { useTutorStream, type DoneStreamPayload } from "./useTutorStream.js";

type ExplanationEvent = Extract<ClientLearningEvent, { type: "explanation" }>;

export function ExplanationPanel({
  courseId,
  unit,
  explanation,
  html,
  disabled,
  onDone,
}: {
  readonly courseId: string;
  readonly unit: UnitKind;
  readonly explanation: ExplanationEvent | null;
  readonly html: string;
  readonly disabled: boolean;
  readonly onDone: (payload: DoneStreamPayload) => void;
}) {
  const stream = useTutorStream();

  const startExplanation = () => {
    if (disabled || stream.isStreaming) return;
    void stream.start({
      path: courseExplanationPath(courseId, unit),
      onDone,
    });
  };

  if (explanation) {
    return (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <p className="eyebrow">讲解 · Explanation</p>
              <h2 className="font-display text-2xl font-semibold tracking-tight">
                讲解
              </h2>
              <CardDescription>
                讲解由 AI 生成，可能有误；关键结论请结合原文和实际验证核对。
              </CardDescription>
            </div>
            <Badge variant="success">已生成</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <MarkdownContent html={html} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">讲解 · Explanation</p>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              讲解
            </h2>
            <CardDescription>
              先理解这个单元的核心内容，再继续追问或进入自检。
            </CardDescription>
          </div>
          <Badge variant={stream.isStreaming ? "secondary" : "outline"}>
            {stream.isStreaming ? "生成中" : "待生成"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {stream.isStreaming ? (
          <div className="rounded-sm border border-border bg-background/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p
                role="status"
                className="flex items-center gap-2 text-sm font-medium text-muted-foreground"
              >
                正在生成讲解…
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={stream.cancel}
              >
                <Square aria-hidden="true" />
                停止生成
              </Button>
            </div>
            <div
              aria-live="polite"
              className="mt-3 whitespace-pre-wrap break-words text-sm leading-7"
            >
              {stream.text || "正在思考…"}
            </div>
          </div>
        ) : (
          <>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
              开始后会流式显示原文，完成后切换为安全排版的讲解。取消或失败不会保存半截内容。
            </p>
            {stream.status === "canceled" ? (
              <p className="text-sm text-muted-foreground">已取消生成，可以重新开始。</p>
            ) : null}
            {stream.status === "error" ? (
              <Alert variant="destructive">
                <CircleAlert aria-hidden="true" />
                <div className="space-y-1">
                  <AlertTitle>讲解生成失败</AlertTitle>
                  <AlertDescription>{stream.error}</AlertDescription>
                </div>
              </Alert>
            ) : null}
            <Button
              type="button"
              disabled={disabled}
              onClick={startExplanation}
            >
              <Play aria-hidden="true" />
              {stream.status === "error" || stream.status === "canceled"
                ? "重新尝试"
                : "开始讲解"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
