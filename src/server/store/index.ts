export * from "./contracts.js";
export {
  FileCourseStore,
  type FileCourseStoreOptions,
} from "./file-store.js";
export {
  FileJobPlanStore,
  JobPlanStoreError,
  type JobPlanListResult,
  type JobPlanStore,
  type JobPlanStoreErrorCode,
  type JobPlanWarning,
  type JobPlanWarningCode,
} from "./job-plan-store.js";
export * from "./progress.js";

import type { CourseStore } from "./contracts.js";
import { FileCourseStore } from "./file-store.js";
import type { JobPlanStore } from "./job-plan-store.js";
import { FileJobPlanStore } from "./job-plan-store.js";

export function createFileCourseStore(dataDir: string): CourseStore {
  return new FileCourseStore(dataDir);
}

export function createFileJobPlanStore(dataDir: string): JobPlanStore {
  return new FileJobPlanStore(dataDir);
}
