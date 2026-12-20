export * from "./contracts.js";
export {
  FileCourseStore,
  type FileCourseStoreOptions,
} from "./file-store.js";
export * from "./progress.js";

import type { CourseStore } from "./contracts.js";
import { FileCourseStore } from "./file-store.js";

export function createFileCourseStore(dataDir: string): CourseStore {
  return new FileCourseStore(dataDir);
}
