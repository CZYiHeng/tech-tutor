import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, Sparkles } from "lucide-react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import {
  createCourseInputSchema,
  learnerLevelSchema,
} from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
import { LEARNER_LEVEL_OPTIONS } from "../../lib/labels.js";
import { useHealth } from "../health.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../../components/ui/alert.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.js";
import { Input } from "../../components/ui/input.js";
import { Label } from "../../components/ui/label.js";
import { NativeSelect } from "../../components/ui/select.js";
import { Textarea } from "../../components/ui/textarea.js";
import { useCreateCourse } from "./hooks.js";

const courseFormSchema = z
  .object({
    technology: createCourseInputSchema.shape.technology,
    profile: z
      .object({
        level: learnerLevelSchema,
        goal: z.string().trim().max(500, "学习目标过长"),
      })
      .strict(),
  })
  .strict();

type CourseFormValues = z.infer<typeof courseFormSchema>;

export function CreateCourseForm() {
  const navigate = useNavigate();
  const health = useHealth();
  const createMutation = useCreateCourse();
  const disabledByModel = health.data?.configured === false;

  const form = useForm<CourseFormValues>({
    resolver: zodResolver(courseFormSchema),
    defaultValues: {
      technology: "",
      profile: { level: "beginner", goal: "" },
    },
  });

  const technologyError = form.formState.errors.technology?.message;
  const goalError = form.formState.errors.profile?.goal?.message;

  const onSubmit = form.handleSubmit((values) => {
    if (disabledByModel) return;
    createMutation.mutate(values, {
      onSuccess: (course) => {
        navigate(`/courses/${course.id}/outline`, {
          state: { justCreated: true },
        });
      },
    });
  });

  return (
    <Card>
      <CardHeader className="gap-2 pb-5">
        <p className="eyebrow">新学习路线</p>
        <CardTitle className="text-2xl">开始一门新课</CardTitle>
        <CardDescription>
          说出想学的技术，TechTutor 会先生成一条五单元学习路线。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-5" noValidate onSubmit={onSubmit}>
          <div className="space-y-2">
            <Label htmlFor="course-technology">技术名</Label>
            <Input
              id="course-technology"
              placeholder="例如：Kafka、TLS、React Server Components"
              autoComplete="off"
              aria-invalid={Boolean(technologyError)}
              aria-describedby={technologyError ? "course-technology-error" : undefined}
              {...form.register("technology")}
            />
            {technologyError ? (
              <p
                id="course-technology-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {technologyError}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="course-level">当前基础</Label>
            <NativeSelect
              id="course-level"
              aria-describedby="course-level-hint"
              {...form.register("profile.level")}
            >
              {LEARNER_LEVEL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
            <p id="course-level-hint" className="text-xs leading-relaxed text-muted-foreground">
              决定讲解从哪里开始，以及哪些基础可以跳过。
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="course-goal">学习目标</Label>
              <span className="text-[11px] text-muted-foreground">可选</span>
            </div>
            <Textarea
              id="course-goal"
              placeholder="例如：能判断项目里什么时候该用，以及主要风险是什么。"
              aria-invalid={Boolean(goalError)}
              aria-describedby={goalError ? "course-goal-error" : undefined}
              {...form.register("profile.goal")}
            />
            {goalError ? (
              <p
                id="course-goal-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {goalError}
              </p>
            ) : null}
          </div>

          {createMutation.isError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <div className="space-y-1">
                <AlertTitle>课程创建失败</AlertTitle>
                <AlertDescription>{getErrorMessage(createMutation.error)}</AlertDescription>
              </div>
            </Alert>
          ) : null}

          {disabledByModel ? (
            <p className="text-sm leading-relaxed text-warning">
              模型配置完成后才能生成大纲。
            </p>
          ) : null}

          <Button
            type="submit"
            className="mt-1 w-full"
            disabled={disabledByModel}
            loading={createMutation.isPending}
          >
            {createMutation.isPending ? (
              "正在生成大纲和关键词表…"
            ) : (
              <>
                <Sparkles aria-hidden="true" />
                生成课程大纲
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
