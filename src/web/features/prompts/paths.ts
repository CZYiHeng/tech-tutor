export function promptSettingsPath(): string {
  return "/prompts";
}

export function promptEditorPath(id: string, version: string): string {
  return `/prompts/${encodeURIComponent(id)}/${encodeURIComponent(version)}`;
}
