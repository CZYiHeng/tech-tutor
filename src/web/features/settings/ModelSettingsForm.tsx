import { zodResolver } from "@hookform/resolvers/zod";
import {
  CheckCircle2,
  CircleAlert,
  KeyRound,
  Save,
  Trash2,
  Wifi,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  modelBaseUrlSchema,
  modelIdSchema,
  normalizeModelBaseUrl,
  type ModelSettingsUpdate,
  type ModelSettingsView,
} from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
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
  CardTitle,
} from "../../components/ui/card.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog.js";
import { Input } from "../../components/ui/input.js";
import { Label } from "../../components/ui/label.js";
import {
  useRemoveSavedModelSettings,
  useTestModelConnection,
  useUpdateModelSettings,
} from "./hooks.js";

const settingsFormSchema = z
  .object({
    baseUrl: modelBaseUrlSchema,
    model: modelIdSchema,
    apiKey: z.string().trim().max(4096, "API Key 过长"),
  })
  .strict();

type SettingsFormValues = z.infer<typeof settingsFormSchema>;

function settingsToFormValues(settings: ModelSettingsView): SettingsFormValues {
  return {
    baseUrl: settings.baseUrl ?? "",
    model: settings.model ?? "",
    apiKey: "",
  };
}

function sourceLabel(source: ModelSettingsView["source"]): string {
  if (source === "ui") return "界面配置";
  if (source === "env") return ".env 配置";
  return "未配置";
}

function removalMessage(settings: ModelSettingsView): string {
  if (settings.configured) return "已移除界面配置，当前回退到 .env 配置。";
  if (settings.source === "env") {
    return "已移除界面配置，但 .env 配置不完整，模型尚未配置。";
  }
  return "已移除界面配置，模型当前未配置。";
}

export function ModelSettingsForm({
  settings,
}: {
  readonly settings: ModelSettingsView;
}) {
  const updateMutation = useUpdateModelSettings();
  const removeMutation = useRemoveSavedModelSettings();
  const testMutation = useTestModelConnection();
  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: settingsToFormValues(settings),
  });

  const [clearKey, setClearKey] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    readonly kind: "success" | "error";
    readonly message: string;
  } | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);

  const baseUrlValue = form.watch("baseUrl");
  const apiKeyValue = form.watch("apiKey");
  const baseUrlChanged =
    normalizeModelBaseUrl(baseUrlValue) !== settings.baseUrl;
  const busy =
    updateMutation.isPending ||
    removeMutation.isPending ||
    testMutation.isPending;
  const dirty = form.formState.isDirty || clearKey;
  const baseUrlError = form.formState.errors.baseUrl?.message;
  const modelError = form.formState.errors.model?.message;
  const apiKeyError = form.formState.errors.apiKey?.message;

  useEffect(() => {
    if (apiKeyValue.trim().length > 0) setClearKey(false);
  }, [apiKeyValue]);

  const apiKeyHint = clearKey
    ? "保存后将清除已保存的 API Key。"
    : settings.hasApiKey && baseUrlChanged
      ? "API 地址已更换，旧 Key 不会沿用；留空保存表示不使用 Key。"
      : settings.hasApiKey
        ? "已保存 API Key；留空保持不变。"
        : "本地模型可留空；远程服务通常需要 API Key。";

  const apiKeyPlaceholder = clearKey
    ? "保存后将清除"
    : settings.hasApiKey && !baseUrlChanged
      ? "已保存（留空保持不变）"
      : "输入 API Key（本地模型可留空）";

  const testHint = !settings.configured
    ? "保存可用的 API 地址和模型后才能测试连接。"
    : dirty
      ? "有未保存的修改。请先保存，再测试已保存的配置。"
      : "使用已保存的配置发送一次最小请求，可能产生少量模型调用费用。";

  const onSubmit = form.handleSubmit((values) => {
    updateMutation.reset();
    setSuccessMessage(null);
    setTestResult(null);

    const submittedBaseUrlChanged = values.baseUrl !== settings.baseUrl;
    const apiKey = clearKey
      ? null
      : values.apiKey.length > 0
        ? values.apiKey
        : submittedBaseUrlChanged
          ? null
          : undefined;
    const input: ModelSettingsUpdate = {
      baseUrl: values.baseUrl,
      model: values.model,
      ...(apiKey === undefined ? {} : { apiKey }),
    };

    updateMutation.mutate(input, {
      onSuccess: (next) => {
        form.reset(settingsToFormValues(next));
        setClearKey(false);
        setSuccessMessage("模型设置已保存并立即生效。");
      },
    });
  });

  const clearSavedKey = (checked: boolean) => {
    setClearKey(checked);
    if (checked) {
      form.setValue("apiKey", "", {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  };

  const testConnection = () => {
    setTestResult(null);
    testMutation.mutate(undefined, {
      onSuccess: () => {
        setTestResult({
          kind: "success",
          message: "连接成功，模型给出了响应。",
        });
      },
      onError: (error) => {
        setTestResult({
          kind: "error",
          message: getErrorMessage(error),
        });
      },
    });
  };

  const openRemoveDialog = () => {
    removeMutation.reset();
    setRemoveOpen(true);
  };

  const handleRemoveOpenChange = (next: boolean) => {
    setRemoveOpen(next);
    if (!next) removeMutation.reset();
  };

  const removeSavedConfig = () => {
    removeMutation.mutate(undefined, {
      onSuccess: (next) => {
        form.reset(settingsToFormValues(next));
        setClearKey(false);
        setTestResult(null);
        setRemoveOpen(false);
        setSuccessMessage(removalMessage(next));
      },
    });
  };

  const sourceText = sourceLabel(settings.source);
  const sourceVariant =
    settings.source === "ui"
      ? "default"
      : settings.source === "env"
        ? "secondary"
        : "warning";

  return (
      <>
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <CardTitle className="text-2xl">模型接口</CardTitle>
              <CardDescription>
                支持任何 OpenAI 兼容接口。保存后立即对新的生成生效，已经开始的生成继续使用原配置。
              </CardDescription>
            </div>
            <Badge variant={settings.configured ? "success" : "warning"}>
              {settings.configured ? "已配置" : "未配置"}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={sourceVariant}>来源：{sourceText}</Badge>
            {settings.hasApiKey ? (
              <Badge variant="outline">
                <KeyRound aria-hidden="true" />
                API Key 已保存
              </Badge>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {settings.warning ? (
            <Alert variant="warning">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>界面模型设置读取异常</AlertTitle>
                <AlertDescription>{settings.warning}</AlertDescription>
              </div>
            </Alert>
          ) : null}

          <form className="space-y-5" noValidate onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="model-base-url">API 地址</Label>
              <Input
                id="model-base-url"
                placeholder="https://api.deepseek.com"
                autoComplete="off"
                disabled={busy}
                aria-invalid={Boolean(baseUrlError)}
                aria-describedby={
                  baseUrlError
                    ? "model-base-url-hint model-base-url-error"
                    : "model-base-url-hint"
                }
                {...form.register("baseUrl")}
              />
              <p
                id="model-base-url-hint"
                className="text-xs leading-relaxed text-muted-foreground"
              >
                填写接口根地址，不要包含 /chat/completions。例如：DeepSeek
                https://api.deepseek.com；OpenAI https://api.openai.com/v1；Ollama
                http://localhost:11434/v1。
              </p>
              {baseUrlError ? (
                <p
                  id="model-base-url-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {baseUrlError}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="model-id">模型 ID</Label>
              <Input
                id="model-id"
                placeholder="例如：deepseek-chat"
                autoComplete="off"
                disabled={busy}
                aria-invalid={Boolean(modelError)}
                aria-describedby={modelError ? "model-id-error" : undefined}
                {...form.register("model")}
              />
              {modelError ? (
                <p
                  id="model-id-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {modelError}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="model-api-key">API Key</Label>
              <Input
                id="model-api-key"
                type="password"
                autoComplete="off"
                placeholder={apiKeyPlaceholder}
                disabled={busy}
                aria-invalid={Boolean(apiKeyError)}
                aria-describedby={
                  apiKeyError
                    ? "model-api-key-hint model-api-key-error"
                    : "model-api-key-hint"
                }
                {...form.register("apiKey")}
              />
              <p
                id="model-api-key-hint"
                className="text-xs leading-relaxed text-muted-foreground"
              >
                {apiKeyHint}
              </p>
              {apiKeyError ? (
                <p
                  id="model-api-key-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {apiKeyError}
                </p>
              ) : null}
              {settings.hasApiKey ? (
                <label
                  htmlFor="model-clear-api-key"
                  className="flex w-fit cursor-pointer items-center gap-2 text-sm text-foreground"
                >
                  <input
                    id="model-clear-api-key"
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={clearKey}
                    disabled={busy}
                    onChange={(event) => {
                      clearSavedKey(event.target.checked);
                    }}
                  />
                  清除已保存的 API Key
                </label>
              ) : null}
            </div>

            {successMessage && !dirty ? (
              <Alert variant="success">
                <CheckCircle2 aria-hidden="true" />
                <div className="space-y-1">
                  <AlertTitle>操作完成</AlertTitle>
                  <AlertDescription>{successMessage}</AlertDescription>
                </div>
              </Alert>
            ) : null}

            {updateMutation.isError ? (
              <Alert variant="destructive">
                <CircleAlert aria-hidden="true" />
                <div className="space-y-1">
                  <AlertTitle>保存失败</AlertTitle>
                  <AlertDescription>
                    {getErrorMessage(updateMutation.error)}
                  </AlertDescription>
                </div>
              </Alert>
            ) : null}

            {testResult && !dirty ? (
              <Alert
                variant={testResult.kind === "success" ? "success" : "destructive"}
              >
                {testResult.kind === "success" ? (
                  <CheckCircle2 aria-hidden="true" />
                ) : (
                  <CircleAlert aria-hidden="true" />
                )}
                <div className="space-y-1">
                  <AlertTitle>
                    {testResult.kind === "success" ? "连接成功" : "连接测试失败"}
                  </AlertTitle>
                  <AlertDescription>{testResult.message}</AlertDescription>
                </div>
              </Alert>
            ) : null}

            <div className="space-y-2 border-t border-border/60 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={busy}
                  loading={updateMutation.isPending}
                >
                  <Save aria-hidden="true" />
                  保存配置
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!settings.configured || dirty || busy}
                  loading={testMutation.isPending}
                  onClick={testConnection}
                >
                  <Wifi aria-hidden="true" />
                  测试连接
                </Button>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {testHint}
              </p>
            </div>
          </form>

          {settings.hasSavedConfig ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold">移除界面配置</h2>
                <p className="max-w-lg text-xs leading-relaxed text-muted-foreground">
                  移除后回退到 .env；如果 .env 也未配置，模型将变为未配置。此操作不会修改
                  .env。
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:bg-destructive/5 hover:text-destructive"
                disabled={busy}
                onClick={openRemoveDialog}
              >
                <Trash2 aria-hidden="true" />
                移除界面配置
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={removeOpen} onOpenChange={handleRemoveOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>移除界面模型设置？</DialogTitle>
            <DialogDescription>
              这会删除界面中保存的 API Key 和模型设置。之后将回退到 .env
              配置；如果 .env 也未配置，模型将变为未配置。此操作无法撤销。
            </DialogDescription>
          </DialogHeader>
          {removeMutation.isError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>移除失败</AlertTitle>
                <AlertDescription>
                  {getErrorMessage(removeMutation.error)}
                </AlertDescription>
              </div>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={removeMutation.isPending}
              onClick={() => handleRemoveOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={removeMutation.isPending}
              onClick={removeSavedConfig}
            >
              确认移除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
