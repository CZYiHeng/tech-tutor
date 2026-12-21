import { CircleAlert, Plus, Sparkles, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  createJobPlanInputSchema,
  MAX_JOB_DESCRIPTIONS,
  type LearnerLevel,
} from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.js";
import { Label } from "../../components/ui/label.js";
import { NativeSelect } from "../../components/ui/select.js";
import { Textarea } from "../../components/ui/textarea.js";
import { useHealth } from "../health.js";
import { LEARNER_LEVEL_OPTIONS } from "../../lib/labels.js";
import { useCreateJobPlan } from "./hooks.js";
import { jobPlanPath } from "./paths.js";

interface FormErrors {
  readonly items: readonly string[];
  readonly general: readonly string[];
}

const EMPTY_ERRORS: FormErrors = { items: [], general: [] };

export function JobPlanForm() {
  const navigate = useNavigate();
  const health = useHealth();
  const createMutation = useCreateJobPlan();
  const disabledByModel = health.data?.configured === false;
  const [descriptions, setDescriptions] = useState<string[]>([""]);
  const [level, setLevel] = useState<LearnerLevel>("beginner");
  const [errors, setErrors] = useState<FormErrors>(EMPTY_ERRORS);

  const updateDescription = (index: number, value: string) => {
    setDescriptions((current) =>
      current.map((description, itemIndex) =>
        itemIndex === index ? value : description,
      ),
    );
    setErrors(EMPTY_ERRORS);
  };

  const addDescription = () => {
    if (descriptions.length >= MAX_JOB_DESCRIPTIONS) return;
    setDescriptions((current) => [...current, ""]);
    setErrors(EMPTY_ERRORS);
  };

  const removeDescription = (index: number) => {
    if (descriptions.length <= 1) return;
    setDescriptions((current) =>
      current.filter((_description, itemIndex) => itemIndex !== index),
    );
    setErrors(EMPTY_ERRORS);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabledByModel || createMutation.isPending) return;

    const parsed = createJobPlanInputSchema.safeParse({
      jobDescriptions: descriptions,
      level,
    });
    if (!parsed.success) {
      const items = descriptions.map(() => "");
      const general: string[] = [];
      for (const issue of parsed.error.issues) {
        if (
          issue.path[0] === "jobDescriptions" &&
          typeof issue.path[1] === "number"
        ) {
          const index = issue.path[1];
          if (items[index] === "") items[index] = issue.message;
        } else {
          general.push(issue.message);
        }
      }
      setErrors({ items, general });
      return;
    }

    setErrors(EMPTY_ERRORS);
    createMutation.mutate(parsed.data, {
      onSuccess: (plan) => {
        navigate(jobPlanPath(plan.id));
      },
    });
  };

  return (
    <Card>
      <CardHeader className="gap-2 pb-5">
        <p className="eyebrow">新岗位计划</p>
        <CardTitle className="text-2xl">粘贴岗位描述</CardTitle>
        <CardDescription>
          从招聘软件复制岗位描述原文，TechTutor 会提炼岗位要解决的问题和学习目标。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-5" noValidate onSubmit={handleSubmit}>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">岗位描述</span>
              <span className="text-[11px] text-muted-foreground">
                最多 {MAX_JOB_DESCRIPTIONS} 条
              </span>
            </div>
            {descriptions.map((description, index) => {
              const fieldError = errors.items[index];
              const textareaId = `job-description-${index}`;
              const errorId = `${textareaId}-error`;
              return (
                <div key={index} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={textareaId} className="text-[13px]">
                      岗位描述 {index + 1}
                    </Label>
                    {descriptions.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[12px]"
                        aria-label={`删除岗位描述 ${index + 1}`}
                        onClick={() => removeDescription(index)}
                      >
                        <X aria-hidden="true" />
                        删除
                      </Button>
                    ) : null}
                  </div>
                  <Textarea
                    id={textareaId}
                    rows={5}
                    value={description}
                    placeholder="粘贴岗位描述原文，例如职责、任职要求等…"
                    aria-invalid={Boolean(fieldError)}
                    aria-describedby={fieldError ? errorId : undefined}
                    onChange={(event) => updateDescription(index, event.target.value)}
                  />
                  {fieldError ? (
                    <p
                      id={errorId}
                      role="alert"
                      className="text-sm text-destructive"
                    >
                      {fieldError}
                    </p>
                  ) : null}
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={descriptions.length >= MAX_JOB_DESCRIPTIONS}
              onClick={addDescription}
            >
              <Plus aria-hidden="true" />
              添加岗位描述
            </Button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="job-level">当前基础</Label>
            <NativeSelect
              id="job-level"
              value={level}
              onChange={(event) => {
                setLevel(event.target.value as LearnerLevel);
                setErrors(EMPTY_ERRORS);
              }}
            >
              {LEARNER_LEVEL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs leading-relaxed text-muted-foreground">
              用于调整问题优先级和后续课程的学习目标。
            </p>
          </div>

          {errors.general.length > 0 ? (
            <div role="alert" className="space-y-1 text-sm text-destructive">
              {errors.general.map((message, index) => (
                <p key={`${message}-${index}`}>{message}</p>
              ))}
            </div>
          ) : null}

          <p className="text-xs leading-relaxed text-muted-foreground">
            只粘贴岗位描述文本，不要输入账号、密码或其他敏感信息。分析时岗位描述会发送到你配置的模型。
          </p>

          {createMutation.isError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>岗位分析失败</AlertTitle>
                <AlertDescription>
                  {getErrorMessage(createMutation.error)}
                </AlertDescription>
              </div>
            </Alert>
          ) : null}

          {disabledByModel ? (
            <p className="text-sm leading-relaxed text-warning">
              模型配置完成后才能分析岗位描述。
            </p>
          ) : null}

          <Button
            type="submit"
            className="mt-1 w-full"
            disabled={disabledByModel}
            loading={createMutation.isPending}
          >
            {createMutation.isPending ? (
              "正在分析岗位描述…"
            ) : (
              <>
                <Sparkles aria-hidden="true" />
                分析岗位描述
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
