import { randomUUID } from "node:crypto";
import {
  courseSchema,
  courseProgressSchema,
  createCourseInputSchema,
  glossaryEventSchema,
  outlineEditInputSchema,
  type ClientLearningEvent,
  type Course,
  type CourseProgress,
  type CourseProgressView,
  type CreateCourseInput,
  type LearningEventOfType,
  type OutlineEditInput,
} from "../../shared/index.js";
import { ModelError } from "../ai/model-runner.js";
import type { TutorAI } from "../ai/tutor-ai.js";
import { renderCourseMarkdown } from "../export-markdown.js";
import {
  buildGlossarySource,
  glossarySourceFingerprint,
} from "../glossary-source.js";
import { renderLearningHistoryHtml } from "../learning-history.js";
import { toClientLearningEvents } from "../projection.js";
import type {
  CourseListResult,
  CourseStore,
  StoreWarning,
} from "../store/contracts.js";
import { deriveCourseProgress } from "../store/progress.js";
import { ServiceError } from "./errors.js";
import type { GenerationLock } from "./generation-lock.js";

export interface CourseService {
  create(
    input: CreateCourseInput,
    options?: { readonly signal?: AbortSignal },
  ): Promise<Course>;
  list(): Promise<CourseListResult>;
  get(id: string): Promise<Course | null>;
  getDetail(id: string): Promise<CourseDetail | null>;
  updateState(id: string, progress: CourseProgress): Promise<Course | null>;
  exportMarkdown(id: string): Promise<CourseExport | null>;
  updateOutline(id: string, input: OutlineEditInput): Promise<Course | null>;
  delete(id: string): Promise<boolean>;
}

export interface CourseDetail {
  readonly course: Course;
  readonly activities: ClientLearningEvent[];
  readonly progress: CourseProgressView;
  readonly rendered: Record<string, string>;
  readonly warnings: StoreWarning[];
}

export interface CourseExport {
  readonly filename: string;
  readonly markdown: string;
}

export interface CourseServiceOptions {
  readonly store: CourseStore;
  readonly tutorAI: TutorAI;
  readonly generationLock: GenerationLock;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

export function createCourseService({
  store,
  tutorAI,
  generationLock,
  now = () => new Date(),
  newId = () => randomUUID(),
}: CourseServiceOptions): CourseService {
  return {
    async create(input, options = {}) {
      const validatedInput = createCourseInputSchema.parse(input);
      const generated = await tutorAI.outline(validatedInput, {
        signal: options.signal,
      });
      const timestamp = now().toISOString();
      const course = courseSchema.parse({
        schemaVersion: 1,
        id: newId(),
        technology: validatedInput.technology,
        profile: validatedInput.profile,
        outline: generated.outline,
        outlineMeta: generated.meta,
        progress: { currentUnitId: "problem", completedUnits: [] },
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const source = buildGlossarySource(course, []);
      const sourceFingerprint = glossarySourceFingerprint(source);
      let glossaryEvent: LearningEventOfType<"glossary"> | undefined;
      try {
        const generated = await tutorAI.glossary(source, {
          signal: options.signal,
        });
        if (options.signal?.aborted) {
          throw new ModelError("aborted", "模型请求已取消。");
        }
        const parsed = glossaryEventSchema.safeParse({
          id: newId(),
          at: now().toISOString(),
          type: "glossary",
          data: {
            ...generated.glossary,
            sourceFingerprint,
          },
          meta: generated.meta,
        });
        if (parsed.success) {
          glossaryEvent = parsed.data;
        }
      } catch (error) {
        const aborted =
          options.signal?.aborted ||
          (error instanceof ModelError && error.code === "aborted");
        if (aborted) {
          if (error instanceof ModelError && error.code === "aborted") {
            throw error;
          }
          throw new ModelError("aborted", "模型请求已取消。");
        }
        // 关键词表是课程的附加产物；生成失败不阻塞课程创建。
      }

      await store.createCourse(course);
      if (glossaryEvent) {
        try {
          await store.appendEvent(course.id, glossaryEvent);
        } catch {
          // 课程已经创建；关键词表可由关键词表页自动重试。
        }
      }
      return course;
    },

    async list() {
      return store.listCourses();
    },

    async get(id) {
      return store.readCourse(id);
    },

    async getDetail(id) {
      const course = await store.readCourse(id);
      if (!course) return null;
      const events = await store.readEvents(id);
      return {
        course,
        activities: toClientLearningEvents(events.events),
        progress: deriveCourseProgress(course, events.events),
        rendered: renderLearningHistoryHtml(events.events),
        warnings: events.warnings,
      };
    },

    async updateState(id, progressInput) {
      const validated = courseProgressSchema.parse(progressInput);
      const course = await store.readCourse(id);
      if (!course) return null;

      const updated = courseSchema.parse({
        ...course,
        progress: validated,
        updatedAt: now().toISOString(),
      });
      await store.saveCourse(updated);
      return updated;
    },

    async exportMarkdown(id) {
      const course = await store.readCourse(id);
      if (!course) return null;

      const events = await store.readEvents(id);
      const progress = deriveCourseProgress(course, events.events);
      return {
        filename: `tech-tutor-${course.id}.md`,
        markdown: renderCourseMarkdown({
          course,
          activities: toClientLearningEvents(events.events),
          progress,
          warnings: events.warnings,
        }),
      };
    },

    async updateOutline(id, input) {
      const validatedInput = outlineEditInputSchema.parse(input);
      const lease = generationLock.tryAcquire(id);
      if (!lease) {
        throw new ServiceError(
          "generation_in_progress",
          "课程正在生成内容，请稍后再试。",
        );
      }

      try {
        const course = await store.readCourse(id);
        if (!course) return null;

        const events = await store.readEvents(id);
        if (
          events.events.some((event) => event.type !== "glossary") ||
          events.warnings.length > 0
        ) {
          throw new ServiceError(
            "outline_locked",
            "课程已有学习内容或事件记录损坏，不能再修改大纲。",
          );
        }

        const updated = courseSchema.parse({
          ...course,
          outline: {
            ...course.outline,
            sections: validatedInput.sections,
          },
          updatedAt: now().toISOString(),
        });

        await store.saveCourse(updated);
        return updated;
      } finally {
        lease.release();
      }
    },

    async delete(id) {
      const lease = generationLock.tryAcquire(id);
      if (!lease) {
        throw new ServiceError(
          "generation_in_progress",
          "课程正在生成内容，请稍后再试。",
        );
      }
      try {
        return await store.deleteCourse(id);
      } finally {
        lease.release();
      }
    },
  };
}
