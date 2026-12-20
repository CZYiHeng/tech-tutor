import type { Course, LearningEvent } from "../../shared/index.js";

export type StoreWarningCode = "corrupt_course" | "corrupt_event";

export interface StoreWarning {
  readonly code: StoreWarningCode;
  readonly file: string;
  readonly line?: number;
  readonly message: string;
}

export interface CourseListResult {
  readonly courses: Course[];
  readonly warnings: StoreWarning[];
}

export interface EventReadResult<TEvent = LearningEvent> {
  readonly events: TEvent[];
  readonly warnings: StoreWarning[];
}

export type StoreErrorCode =
  | "invalid_id"
  | "invalid_course"
  | "course_exists"
  | "course_not_found"
  | "course_corrupt"
  | "invalid_event"
  | "io_error";

export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(code: StoreErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StoreError";
    this.code = code;
  }
}

export interface CourseStore<TEvent = LearningEvent> {
  listCourses(): Promise<CourseListResult>;
  readCourse(id: string): Promise<Course | null>;
  createCourse(course: Course): Promise<void>;
  saveCourse(course: Course): Promise<void>;
  readEvents(id: string): Promise<EventReadResult<TEvent>>;
  appendEvent(id: string, event: TEvent): Promise<void>;
  deleteCourse(id: string): Promise<boolean>;
}
