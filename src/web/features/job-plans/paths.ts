export const jobPlansPath = "/jobs";

export function jobPlanPath(id: string): string {
  return `/jobs/${encodeURIComponent(id)}`;
}
