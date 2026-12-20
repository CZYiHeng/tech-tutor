import type { UnitKind } from "../../../shared/index.js";

export function courseOutlinePath(id: string): string {
  return `/courses/${encodeURIComponent(id)}/outline`;
}

export function courseLearnPath(id: string, kind: UnitKind): string {
  return `/courses/${encodeURIComponent(id)}/learn?section=${kind}`;
}

export function courseTaskPath(id: string, kind: UnitKind): string {
  return `/courses/${encodeURIComponent(id)}/tasks/${kind}`;
}

export function courseExamplePath(id: string, kind: UnitKind): string {
  return `/courses/${encodeURIComponent(id)}/examples/${kind}`;
}

export function courseExampleApiPath(id: string, kind: UnitKind): string {
  return `/api/courses/${encodeURIComponent(id)}/units/${kind}/example`;
}

export function courseExplanationPath(id: string, kind: UnitKind): string {
  return `/api/courses/${encodeURIComponent(id)}/units/${kind}/explanation`;
}

export function courseChatPath(id: string): string {
  return `/api/courses/${encodeURIComponent(id)}/chat`;
}

export function courseFocusPath(
  id: string,
  attemptId: string,
  criterionIndex: number,
): string {
  return `/courses/${encodeURIComponent(id)}/focus/${encodeURIComponent(attemptId)}/${criterionIndex}`;
}

export function courseFocusLessonPath(id: string): string {
  return `/api/courses/${encodeURIComponent(id)}/focus-lessons`;
}

export function courseGlossaryPath(id: string): string {
  return `/courses/${encodeURIComponent(id)}/glossary`;
}

export function courseGlossaryApiPath(id: string): string {
  return `/api/courses/${encodeURIComponent(id)}/glossary`;
}

export function courseExportPath(id: string): string {
  return `/api/courses/${encodeURIComponent(id)}/export`;
}
