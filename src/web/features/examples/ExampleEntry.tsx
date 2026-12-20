import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { UnitKind } from "../../../shared/index.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "../../components/ui/card.js";
import { courseExamplePath } from "../courses/paths.js";

export function ExampleEntry({
  courseId,
  unitKind,
  hasTaskDefinition,
  hasTaskAttempt,
  hasExample,
}: {
  readonly courseId: string;
  readonly unitKind: UnitKind;
  readonly hasTaskDefinition: boolean;
  readonly hasTaskAttempt: boolean;
  readonly hasExample: boolean;
}) {
  const statusText = hasExample
    ? "已有示例"
    : hasTaskAttempt
      ? "可生成"
      : hasTaskDefinition
        ? "首次提交后可见"
        : "先完成任务";

  return (
    <Card>
      <CardHeader className="gap-2 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="eyebrow">对照 · Example</p>
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              示例学习
            </h2>
          </div>
          <Badge variant={hasExample ? "success" : "outline"}>{statusText}</Badge>
        </div>
        <CardDescription className="leading-relaxed">
          对照一份完整示例学习：示例给出完整设计文档、推理过程、常见错误，以及对照任务评分标准的说明。首次提交设计文档任务后可见。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link to={courseExamplePath(courseId, unitKind)}>
            进入示例学习
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
