import type { Course, UnitKind } from "../../../shared/index.js";
import { Button } from "../../components/ui/button.js";
import { sectionTitle } from "../../lib/labels.js";
import { useLearningStreamSummary } from "./LearningStreams.js";

export function BackgroundStreamNotice({
  course,
  selected,
  onSelect,
}: {
  readonly course: Course;
  readonly selected: UnitKind;
  readonly onSelect: (kind: UnitKind) => void;
}) {
  const { active, cancel } = useLearningStreamSummary();
  const background = active.filter((stream) => stream.unit !== selected);
  if (background.length === 0) return null;

  return (
    <div className="space-y-2">
      {background.map((stream) => {
        const title = sectionTitle(course, stream.unit);
        const action =
          stream.kind === "explanation"
            ? { label: "讲解", progress: "正在后台生成", stop: "停止生成" }
            : { label: "追问", progress: "正在后台回答", stop: "停止回答" };
        return (
          <div
            key={stream.key}
            className="rounded-sm border border-border bg-muted/40 px-4 py-3 text-sm leading-relaxed"
          >
            <p role="status">
              「{title}」的{action.label}
              {action.progress}，完成后会自动保存；完成或停止前不能开始新的生成。
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onSelect(stream.unit)}
              >
                回到该单元
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => cancel(stream.key)}
              >
                {action.stop}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
