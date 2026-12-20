import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import type { Course, UnitKind } from "../../../shared/index.js";
import { getErrorMessage } from "../../api/client.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import { useUpdateState } from "../courses/hooks.js";

export function UnitCompletionControl({
  course,
  unit,
  disabled,
}: {
  readonly course: Course;
  readonly unit: UnitKind;
  readonly disabled: boolean;
}) {
  const updateState = useUpdateState(course.id);
  const [error, setError] = useState<string | null>(null);
  const completed = course.progress.completedUnits.includes(unit);

  async function completeUnit() {
    setError(null);
    try {
      await updateState.mutateAsync({
        currentUnitId: unit,
        completedUnits: [
          ...new Set([...course.progress.completedUnits, unit]),
        ],
      });
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      {completed ? (
        <Badge variant="success">
          <CheckCircle2 aria-hidden="true" />
          已完成
        </Badge>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          loading={updateState.isPending}
          disabled={disabled}
          onClick={() => {
            void completeUnit();
          }}
        >
          <CheckCircle2 aria-hidden="true" />
          完成本单元
        </Button>
      )}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
