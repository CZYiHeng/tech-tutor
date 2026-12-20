import { createHash } from "node:crypto";
import {
  UNIT_KINDS,
  type Course,
  type LearningEvent,
  type LearningEventOfType,
  type UnitKind,
} from "../shared/index.js";
import type { GlossaryInput } from "./ai/tutor-ai.js";

export const MAX_GLOSSARY_EXPLANATION_LENGTH = 8_000;

export function latestExplanation(
  events: readonly LearningEvent[],
  unitKind: UnitKind,
): LearningEventOfType<"explanation"> | undefined {
  return events
    .filter(
      (event): event is LearningEventOfType<"explanation"> =>
        event.type === "explanation" && event.unitId === unitKind,
    )
    .at(-1);
}

/**
 * 组装关键词表的输入来源。生成和刷新必须共用这一函数，
 * 否则来源指纹和实际送给模型的内容会不一致。
 */
export function buildGlossarySource(
  course: Pick<Course, "technology" | "profile" | "outline">,
  events: readonly LearningEvent[],
): GlossaryInput {
  return {
    technology: course.technology,
    profile: course.profile,
    outline: course.outline,
    units: UNIT_KINDS.map((unitId) => {
      const explanation = latestExplanation(events, unitId);
      return {
        unitId,
        explanation: explanation
          ? explanation.data.content.slice(0, MAX_GLOSSARY_EXPLANATION_LENGTH)
          : null,
      };
    }),
  };
}

export function glossarySourceFingerprint(source: GlossaryInput): string {
  return createHash("sha256").update(JSON.stringify(source)).digest("hex");
}
