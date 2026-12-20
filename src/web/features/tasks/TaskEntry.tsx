import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { UnitKind, UnitProgressView } from "../../../shared/index.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "../../components/ui/card.js";
import { courseTaskPath } from "../courses/paths.js";
import { taskStatusText } from "../../lib/labels.js";

export function TaskEntry({
  courseId,
  unitKind,
  progress,
}: {
  readonly courseId: string;
  readonly unitKind: UnitKind;
  readonly progress: UnitProgressView;
}) {
  return (
    <Card>
      <CardHeader className="gap-2 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">实践 · Task</p>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              设计文档任务
            </h2>
          </div>
          <Badge
            variant={progress.taskStatus === "attempted" ? "success" : "outline"}
          >
            {taskStatusText(progress.taskStatus, progress.taskAttemptCount)}
          </Badge>
        </div>
        <CardDescription className="leading-relaxed">
          把这一单元的理解落到一份设计文档里。提交后获得 AI 按公开评分标准的逐条反馈，可以修改并重提。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link to={courseTaskPath(courseId, unitKind)}>
            进入设计文档任务
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
