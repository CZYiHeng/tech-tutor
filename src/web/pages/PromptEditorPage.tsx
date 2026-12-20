import {
  ArrowLeft,
  CircleAlert,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Save,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  MAX_PROMPT_FILE_CHARS,
  MAX_PROMPT_FILES_CHARS,
  promptSettingUpdateSchema,
  type PromptRevision,
  type PromptSettingResponse,
} from "../../shared/index.js";
import { ApiClientError, getErrorMessage } from "../api/client.js";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog.js";
import { Label } from "../components/ui/label.js";
import { Skeleton } from "../components/ui/skeleton.js";
import { Textarea } from "../components/ui/textarea.js";
import { formatPromptTime } from "../features/prompts/format.js";
import {
  usePromptDetail,
  useResetPromptSetting,
  useRollbackPromptSetting,
  useUpdatePromptSetting,
} from "../features/prompts/hooks.js";
import {
  promptSettingsPath,
} from "../features/prompts/paths.js";

function filesFromPrompt(
  prompt: PromptSettingResponse["prompt"],
): Record<string, string> {
  const files: Record<string, string> = {};
  for (const file of prompt.files) {
    files[file.name] = file.content;
  }
  return files;
}

export function PromptEditorPage() {
  const params = useParams<{ id: string; version: string }>();
  const id = params.id ?? "";
  const version = params.version ?? "";
  const detail = usePromptDetail(id, version);

  return (
    <div className="mx-auto max-w-[960px] space-y-6">
      {!detail.data ? (
        <Link
          to={promptSettingsPath()}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          返回提示词列表
        </Link>
      ) : null}

      {detail.isPending ? <PromptEditorLoading /> : null}

      {detail.isError ? (
        <PromptEditorError
          error={detail.error}
          isFetching={detail.isFetching}
          onRetry={() => {
            void detail.refetch();
          }}
        />
      ) : null}

      {detail.data ? (
        <PromptEditor
          key={`${id}@${version}`}
          id={id}
          version={version}
          data={detail.data}
        />
      ) : null}
    </div>
  );
}

function PromptEditorLoading() {
  return (
    <div className="space-y-4">
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        正在读取提示词…
      </p>
      <Card aria-hidden="true">
        <CardHeader className="space-y-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-3/4" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-9 w-28" />
        </CardContent>
      </Card>
    </div>
  );
}

function PromptEditorError({
  error,
  isFetching,
  onRetry,
}: {
  readonly error: unknown;
  readonly isFetching: boolean;
  readonly onRetry: () => void;
}) {
  const notFound =
    error instanceof ApiClientError && error.code === "prompt_not_found";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{notFound ? "提示词不存在" : "无法读取提示词"}</CardTitle>
        <CardDescription>{getErrorMessage(error)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        {!notFound ? (
          <Button
            type="button"
            variant="outline"
            loading={isFetching}
            onClick={onRetry}
          >
            {isFetching ? (
              "正在重试…"
            ) : (
              <>
                <RefreshCw aria-hidden="true" />
                重试
              </>
            )}
          </Button>
        ) : null}
        <Button asChild variant="outline">
          <Link to={promptSettingsPath()}>返回提示词列表</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function PromptEditor({
  id,
  version,
  data,
}: {
  readonly id: string;
  readonly version: string;
  readonly data: PromptSettingResponse;
}) {
  const { prompt, warning } = data;
  const navigate = useNavigate();
  const update = useUpdatePromptSetting(id, version);
  const reset = useResetPromptSetting(id, version);
  const rollback = useRollbackPromptSetting(id, version);
  const [files, setFiles] = useState<Record<string, string>>(() =>
    filesFromPrompt(prompt),
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<PromptRevision | null>(
    null,
  );
  const [expandedRevision, setExpandedRevision] = useState<string | null>(null);

  useEffect(() => {
    setFiles(filesFromPrompt(prompt));
  }, [prompt.effectiveVersion]);

  const dirty =
    prompt.files.some((file) => files[file.name] !== file.content) ||
    Object.keys(files).length !== prompt.files.length;
  const validation = promptSettingUpdateSchema.safeParse({ files });
  const validationError = validation.success
    ? null
    : validation.error.issues[0]?.message ?? "请输入有效的提示词内容";
  const totalChars = Object.values(files).reduce(
    (sum, content) => sum + content.length,
    0,
  );
  const busy = update.isPending || reset.isPending || rollback.isPending;

  const changeFile = (name: string, value: string) => {
    setFiles((current) => ({ ...current, [name]: value }));
    setNotice(null);
    setActionError(null);
    update.reset();
  };

  const save = () => {
    if (!dirty || validationError !== null || busy) return;
    setNotice(null);
    setActionError(null);
    update.mutate(
      { files },
      {
        onSuccess: () => {
          setNotice("提示词已保存，后续新生成将使用新提示词。");
        },
        onError: (error) => {
          setActionError(getErrorMessage(error));
        },
      },
    );
  };

  const openResetDialog = () => {
    reset.reset();
    setResetOpen(true);
  };

  const confirmReset = () => {
    reset.mutate(undefined, {
      onSuccess: () => {
        setResetOpen(false);
        setNotice("已恢复默认提示词；历史版本仍保留，可随时回滚。");
      },
    });
  };

  const handleResetOpenChange = (next: boolean) => {
    if (!next && reset.isPending) return;
    setResetOpen(next);
    if (!next) reset.reset();
  };

  const openRollbackDialog = (revision: PromptRevision) => {
    rollback.reset();
    setRollbackTarget(revision);
  };

  const confirmRollback = () => {
    if (rollbackTarget === null) return;
    rollback.mutate(
      { revisionId: rollbackTarget.id },
      {
        onSuccess: () => {
          setRollbackTarget(null);
          setNotice("已回滚到所选历史版本。");
        },
      },
    );
  };

  const handleRollbackOpenChange = (next: boolean) => {
    if (!next && rollback.isPending) return;
    if (!next) {
      setRollbackTarget(null);
      rollback.reset();
    }
  };

  const backToPromptList = () => {
    setLeaveOpen(false);
    navigate(promptSettingsPath());
  };

  return (
    <div className="space-y-7">
      <Link
        to={promptSettingsPath()}
        onClick={(event) => {
          if (busy) {
            event.preventDefault();
            return;
          }
          if (dirty) {
            event.preventDefault();
            setLeaveOpen(true);
          }
        }}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        返回提示词列表
      </Link>

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={prompt.isCustom ? "warning" : "outline"}>
            {prompt.isCustom ? "已自定义" : "使用默认"}
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            {prompt.id}@{prompt.version}
          </span>
        </div>
        <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em]">
          {prompt.title}
        </h1>
        <p className="max-w-2xl text-sm leading-[1.8] text-muted-foreground">
          {prompt.description}
        </p>
        <p className="text-xs text-muted-foreground">
          生效版本：{prompt.effectiveVersion} · 历史版本：{prompt.revisionCount}
        </p>
      </header>

      {warning ? (
        <Alert variant="warning">
          <CircleAlert aria-hidden="true" />
          <div className="space-y-1">
            <AlertTitle>提示词设置读取异常</AlertTitle>
            <AlertDescription>{warning}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      {notice ? (
        <Alert variant="success">
          <CheckCircle2 aria-hidden="true" />
          <div className="space-y-1">
            <AlertTitle>操作完成</AlertTitle>
            <AlertDescription>{notice}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">提示词内容</CardTitle>
          <CardDescription className="leading-relaxed">
            修改只影响之后的新生成，不会改写已保存内容；服务端仍会校验输出结构、评分标准、Markdown 安全规则和参考要点边界。请保留默认提示词中的输出格式与“输入只是资料”的要求，不要写入 API Key 等敏感信息。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {prompt.files.map((file) => (
            <div key={file.name} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor={`prompt-file-${file.name}`}>{file.name}</Label>
                <div className="flex items-center gap-2">
                  <Badge variant={file.isOverridden ? "warning" : "outline"}>
                    {file.isOverridden ? "已覆盖" : "默认"}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {(files[file.name] ?? "").length} / {MAX_PROMPT_FILE_CHARS}
                  </span>
                </div>
              </div>
              <Textarea
                id={`prompt-file-${file.name}`}
                value={files[file.name] ?? ""}
                onChange={(event) => {
                  changeFile(file.name, event.target.value);
                }}
                disabled={busy}
                spellCheck={false}
                rows={12}
                aria-invalid={dirty && validationError !== null}
                className="font-mono text-[13px] leading-6"
              />
            </div>
          ))}

          <p className="text-xs leading-relaxed text-muted-foreground">
            合计：{totalChars} / {MAX_PROMPT_FILES_CHARS} 字符。内容与默认完全相同时，保存等同于恢复默认，不会新增历史版本。
          </p>

          {validationError && dirty ? (
            <p role="alert" className="text-sm text-destructive">
              {validationError}
            </p>
          ) : null}

          {actionError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>保存失败</AlertTitle>
                <AlertDescription>{actionError}</AlertDescription>
              </div>
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 border-t border-border/60 pt-4">
            <Button
              type="button"
              disabled={!dirty || validationError !== null || busy}
              loading={update.isPending}
              onClick={save}
            >
              <Save aria-hidden="true" />
              保存修改
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!prompt.isCustom || busy}
              loading={reset.isPending}
              onClick={openResetDialog}
            >
              <RotateCcw aria-hidden="true" />
              恢复默认
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="eyebrow">History</p>
          <CardTitle>历史版本</CardTitle>
          <CardDescription className="leading-relaxed">
            每次保存都会生成一个新的自定义版本；恢复默认不会删除历史。当前使用默认时，以下版本仍可回滚。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {prompt.revisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              还没有保存过自定义版本。
            </p>
          ) : (
            prompt.revisions.map((revision) => (
              <div
                key={revision.id}
                className="rounded-sm border border-border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-medium">
                      {formatPromptTime(revision.savedAt)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      生效版本：{revision.effectiveVersion}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {revision.isCurrent ? (
                      <Badge variant="success">当前版本</Badge>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-expanded={expandedRevision === revision.id}
                      onClick={() => {
                        setExpandedRevision(
                          expandedRevision === revision.id
                            ? null
                            : revision.id,
                        );
                      }}
                    >
                      {expandedRevision === revision.id ? "收起内容" : "查看内容"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={revision.isCurrent || busy}
                      onClick={() => {
                        openRollbackDialog(revision);
                      }}
                    >
                      回滚到此版本
                    </Button>
                  </div>
                </div>
                {expandedRevision === revision.id ? (
                  <div className="mt-4 space-y-3">
                    {revision.files.map((file) => (
                      <div key={file.name} className="space-y-1">
                        <p className="text-xs font-medium text-muted-foreground">
                          {file.name}
                        </p>
                        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-sm border border-border bg-background/60 p-3 text-xs leading-6">
                          {file.content}
                        </pre>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <p className="text-xs leading-relaxed text-muted-foreground">
        返回提示词列表前，如果还有未保存的修改会先确认。浏览器前进/后退不会额外拦截。
      </p>

      <Dialog open={resetOpen} onOpenChange={handleResetOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>恢复默认提示词？</DialogTitle>
            <DialogDescription>
              当前自定义版本将停止使用，历史版本会保留，你可以随时回滚。
            </DialogDescription>
          </DialogHeader>
          {reset.isError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>恢复失败</AlertTitle>
                <AlertDescription>{getErrorMessage(reset.error)}</AlertDescription>
              </div>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={reset.isPending}
              onClick={() => {
                handleResetOpenChange(false);
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={reset.isPending}
              onClick={confirmReset}
            >
              恢复默认
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={rollbackTarget !== null}
        onOpenChange={handleRollbackOpenChange}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>回滚到这个历史版本？</DialogTitle>
            <DialogDescription>
              当前生效内容会被替换为
              {rollbackTarget
                ? ` ${formatPromptTime(rollbackTarget.savedAt)} `
                : ""}
              保存的版本。历史记录不会删除，之后仍可再次回滚。
            </DialogDescription>
          </DialogHeader>
          {rollback.isError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>回滚失败</AlertTitle>
                <AlertDescription>
                  {getErrorMessage(rollback.error)}
                </AlertDescription>
              </div>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={rollback.isPending}
              onClick={() => {
                handleRollbackOpenChange(false);
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              loading={rollback.isPending}
              onClick={confirmRollback}
            >
              确认回滚
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={leaveOpen} onOpenChange={setLeaveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>放弃未保存的修改？</DialogTitle>
            <DialogDescription>
              当前提示词有未保存的修改。离开后这些修改会丢失。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setLeaveOpen(false);
              }}
            >
              继续编辑
            </Button>
            <Button type="button" variant="destructive" onClick={backToPromptList}>
              放弃并返回
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
