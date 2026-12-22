import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, Send, Square } from "lucide-react";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import {
  chatRequestSchema,
  type ChatRequest,
  type ClientLearningEvent,
  type UnitKind,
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
import { Label } from "../../components/ui/label.js";
import { Textarea } from "../../components/ui/textarea.js";
import { courseChatPath } from "../courses/paths.js";
import { chatStreamKey, useLearningStreamChannel } from "./LearningStreams.js";

type ChatEvent = Extract<ClientLearningEvent, { type: "chat" }>;

const QUICK_PROMPTS = [
  { label: "举个例子", question: "请举一个具体例子说明这个概念。" },
  {
    label: "换个说法",
    question: "请换一种更直白的说法再解释一遍。",
  },
  {
    label: "讲深一点",
    question: "请针对这个单元再讲深入一点，补充实现细节。",
  },
  {
    label: "我还没懂",
    question: "我还没完全懂，请用更基础的方式再解释一下。",
  },
] as const;

export function ChatPanel({
  courseId,
  unit,
  chats,
  rendered,
  explanationExists,
  disabled,
  onCheck,
}: {
  readonly courseId: string;
  readonly unit: UnitKind;
  readonly chats: readonly ChatEvent[];
  readonly rendered: Readonly<Record<string, string>>;
  readonly explanationExists: boolean;
  readonly disabled: boolean;
  readonly onCheck: () => void;
}) {
  const stream = useLearningStreamChannel(chatStreamKey(unit));
  const form = useForm<ChatRequest>({
    resolver: zodResolver(chatRequestSchema),
    defaultValues: { question: stream.pendingQuestion ?? "" },
  });
  const questionError = form.formState.errors.question?.message;
  const chatAvailable = explanationExists && !disabled;
  const activeQuestion = stream.isStreaming ? stream.pendingQuestion : null;
  const completionCountRef = useRef(stream.completionCount);

  useEffect(() => {
    if (completionCountRef.current === stream.completionCount) return;
    completionCountRef.current = stream.completionCount;
    form.reset({ question: "" });
  }, [form, stream.completionCount]);

  const sendQuestion = (question: string) => {
    if (!chatAvailable || stream.isStreaming) return;
    void stream.start({
      path: courseChatPath(courseId),
      body: { question, unit },
      pendingQuestion: question,
    });
  };

  const submitQuestion = form.handleSubmit((values) => {
    sendQuestion(values.question);
  });

  const sendQuickPrompt = (question: string) => {
    if (!chatAvailable || stream.isStreaming) return;
    form.setValue("question", question, {
      shouldValidate: true,
      shouldDirty: true,
    });
    sendQuestion(question);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">追问 · Ask</p>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              追问
            </h2>
            <CardDescription>
              围绕当前单元继续问。AI 回答只针对当前讲解，不会自动切换到其他单元。
            </CardDescription>
          </div>
          {stream.isStreaming ? <Badge variant="secondary">回答中</Badge> : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {chats.length === 0 && activeQuestion === null ? (
          <p className="rounded-sm border border-dashed border-border bg-background/50 px-4 py-6 text-center text-sm text-muted-foreground">
            还没有追问。可以直接输入问题，或从下面的快捷问题开始。
          </p>
        ) : (
          <div className="space-y-6">
            {chats.map((chat) => (
              <ChatExchange
                key={chat.id}
                question={chat.data.user.content}
                html={rendered[chat.id] ?? ""}
              />
            ))}
            {activeQuestion !== null ? (
              <PendingExchange
                question={activeQuestion}
                text={stream.text}
                isStreaming={stream.isStreaming}
              />
            ) : null}
          </div>
        )}

        {!explanationExists ? (
          <p className="text-sm text-muted-foreground">
            先让当前单元生成讲解，再开始追问。
          </p>
        ) : null}

        {stream.status === "error" ? (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <div className="space-y-1">
              <AlertTitle>回答失败</AlertTitle>
              <AlertDescription>
                {stream.error ?? "回答失败，请稍后重试。"}
              </AlertDescription>
            </div>
          </Alert>
        ) : null}

        {stream.status === "canceled" ? (
          <p className="text-sm text-muted-foreground">
            已取消当前回答，问题已保留，可以修改或重试。
          </p>
        ) : null}

        <div className="space-y-4 border-t border-border pt-5">
          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((item) => (
              <Button
                key={item.label}
                type="button"
                size="sm"
                variant="outline"
                disabled={!chatAvailable || stream.isStreaming}
                onClick={() => sendQuickPrompt(item.question)}
              >
                {item.label}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!chatAvailable || stream.isStreaming}
              onClick={onCheck}
            >
              检查一下
            </Button>
          </div>

          <form className="space-y-3" noValidate onSubmit={submitQuestion}>
            <div className="space-y-2">
              <Label htmlFor="chat-question">继续追问</Label>
              <Textarea
                id="chat-question"
                rows={3}
                className="min-h-20"
                placeholder="就当前单元继续追问…"
                disabled={!chatAvailable || stream.isStreaming}
                aria-invalid={Boolean(questionError)}
                aria-describedby={
                  questionError ? "chat-question-error" : undefined
                }
                {...form.register("question")}
              />
              {questionError ? (
                <p
                  id="chat-question-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {questionError}
                </p>
              ) : null}
            </div>
            <div className="flex justify-end">
              {stream.isStreaming ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={stream.cancel}
                >
                  <Square aria-hidden="true" />
                  停止回答
                </Button>
              ) : (
                <Button type="submit" disabled={!chatAvailable}>
                  <Send aria-hidden="true" />
                  发送
                </Button>
              )}
            </div>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}

function ChatExchange({
  question,
  html,
}: {
  readonly question: string;
  readonly html: string;
}) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">
          {question}
        </p>
      </div>
      <div className="flex justify-start">
        <div className="max-w-[95%] border-l-2 border-border pl-4">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            TechTutor
          </p>
          <MarkdownContent html={html} />
        </div>
      </div>
    </div>
  );
}

function PendingExchange({
  question,
  text,
  isStreaming,
}: {
  readonly question: string;
  readonly text: string;
  readonly isStreaming: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">
          {question}
        </p>
      </div>
      <div className="flex justify-start">
        <div className="max-w-[95%] border-l-2 border-border pl-4">
          <p
            role="status"
            className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
          >
            {isStreaming ? "AI 正在回答…" : "回答"}
          </p>
          <div
            aria-live="polite"
            className="whitespace-pre-wrap break-words text-sm leading-7"
          >
            {text || (isStreaming ? "正在思考…" : "")}
          </div>
        </div>
      </div>
    </div>
  );
}
