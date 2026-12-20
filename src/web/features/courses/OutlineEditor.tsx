import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, CircleAlert, Save } from "lucide-react";
import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import {
  outlineEditInputSchema,
  type Course,
  type OutlineEditInput,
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
} from "../../components/ui/card.js";
import { Input } from "../../components/ui/input.js";
import { Label } from "../../components/ui/label.js";
import { Textarea } from "../../components/ui/textarea.js";
import { UNIT_KIND_LABELS } from "../../lib/labels.js";
import { useUpdateOutline } from "./hooks.js";
import { courseLearnPath } from "./paths.js";

type PendingAction = "save" | "start" | null;

function editableSections(course: Course): OutlineEditInput["sections"] {
  return course.outline.sections.map(({ kind, title, focus }) => ({
    kind,
    title,
    focus,
  }));
}

export function OutlineEditor({ course }: { readonly course: Course }) {
  const navigate = useNavigate();
  const updateMutation = useUpdateOutline(course.id);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const form = useForm<OutlineEditInput>({
    resolver: zodResolver(outlineEditInputSchema),
    defaultValues: { sections: editableSections(course) },
  });
  const { fields } = useFieldArray({
    control: form.control,
    name: "sections",
  });
  const isDirty = form.formState.isDirty;
  const learnTarget = courseLearnPath(course.id, course.progress.currentUnitId);

  const persist = (
    values: OutlineEditInput,
    action: Exclude<PendingAction, null>,
    after?: () => void,
  ) => {
    setPendingAction(action);
    updateMutation.mutate(values, {
      onSuccess: (updated) => {
        form.reset({ sections: editableSections(updated) });
        after?.();
      },
      onSettled: () => setPendingAction(null),
    });
  };

  const handleSave = form.handleSubmit((values) => {
    persist(values, "save");
  });

  const handleStart = () => {
    if (!isDirty) {
      navigate(learnTarget);
      return;
    }
    void form.handleSubmit((values) => {
      persist(values, "start", () => navigate(learnTarget));
    })();
  };

  const showSaved =
    updateMutation.isSuccess && !isDirty && !updateMutation.isPending;

  return (
    <Card>
      <CardHeader className="pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">课程结构</p>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              五单元大纲
            </h2>
            <CardDescription>
              可以调整每个单元的标题和重点；单元种类、数量和顺序固定。
            </CardDescription>
          </div>
          {showSaved ? <Badge variant="success">已保存</Badge> : null}
        </div>
      </CardHeader>
      <CardContent>
        <form className="space-y-6" noValidate onSubmit={handleSave}>
          <ol className="border-t border-border">
            {fields.map((field, index) => {
              const titleError =
                form.formState.errors.sections?.[index]?.title?.message;
              const focusError =
                form.formState.errors.sections?.[index]?.focus?.message;
              const titleFieldId = `outline-${field.kind}-title`;
              const focusFieldId = `outline-${field.kind}-focus`;

              return (
                <li
                  key={field.id}
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-border py-5 last:border-b-0"
                >
                  <span
                    aria-hidden="true"
                    className="font-display text-2xl tabular-nums text-clay"
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <Badge variant="outline">{UNIT_KIND_LABELS[field.kind]}</Badge>

                    <div className="mt-4 space-y-2">
                      <Label htmlFor={titleFieldId}>第 {index + 1} 单元标题</Label>
                      <Input
                        id={titleFieldId}
                        aria-invalid={Boolean(titleError)}
                        aria-describedby={titleError ? `${titleFieldId}-error` : undefined}
                        {...form.register(`sections.${index}.title`)}
                      />
                      {titleError ? (
                        <p
                          id={`${titleFieldId}-error`}
                          role="alert"
                          className="text-sm text-destructive"
                        >
                          {titleError}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-4 space-y-2">
                      <Label htmlFor={focusFieldId}>第 {index + 1} 单元重点</Label>
                      <Textarea
                        id={focusFieldId}
                        aria-invalid={Boolean(focusError)}
                        aria-describedby={focusError ? `${focusFieldId}-error` : undefined}
                        {...form.register(`sections.${index}.focus`)}
                      />
                      {focusError ? (
                        <p
                          id={`${focusFieldId}-error`}
                          role="alert"
                          className="text-sm text-destructive"
                        >
                          {focusError}
                        </p>
                      ) : null}
                    </div>

                    <input type="hidden" {...form.register(`sections.${index}.kind`)} />
                  </div>
                </li>
              );
            })}
          </ol>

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

          <div className="flex flex-col-reverse gap-4 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 text-sm leading-relaxed text-muted-foreground">
              <p>顺序和类型固定；这里只修改单元标题和重点。</p>
              {isDirty ? <p>开始学习前会先保存修改。</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="outline"
                disabled={updateMutation.isPending}
                loading={pendingAction === "save"}
              >
                {pendingAction === "save" ? (
                  "正在保存…"
                ) : (
                  <>
                    <Save aria-hidden="true" />
                    保存大纲
                  </>
                )}
              </Button>
              <Button
                type="button"
                disabled={updateMutation.isPending}
                loading={pendingAction === "start"}
                onClick={handleStart}
              >
                {pendingAction === "start" ? (
                  "正在保存并进入…"
                ) : (
                  <>
                    {isDirty ? "保存并开始学习" : "开始学习"}
                    <ArrowRight aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
