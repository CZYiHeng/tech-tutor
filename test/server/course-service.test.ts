import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ModelError,
  OutlineGenerationError,
} from "../../src/server/ai/index.js";
import {
  createCourseService,
  type CourseService,
} from "../../src/server/services/course-service.js";
import { ServiceError } from "../../src/server/services/errors.js";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";
import {
  buildGlossarySource,
  glossarySourceFingerprint,
} from "../../src/server/glossary-source.js";
import {
  createFileCourseStore,
  type CourseStore,
} from "../../src/server/store/index.js";
import type {
  CreateCourseInput,
  GlossaryTerms,
} from "../../src/shared/index.js";
import { makeExplanationEvent } from "./fixtures.js";
import { FakeTutorAI, makeOutlineResult } from "./fake-tutor-ai.js";

const COURSE_ID = "course-test-0001";
const CREATED_AT = new Date("2026-12-15T00:00:00.000Z");
const UPDATED_AT = new Date("2026-12-15T01:00:00.000Z");
const GLOSSARY: GlossaryTerms = {
  terms: [
    {
      term: "std::mutex",
      definition: "互斥量，用来保护临界区。",
      role: "让同一时刻只有一个线程进入被保护的代码。",
      problem: "避免多个线程无同步地修改同一份共享数据。",
    },
  ],
};
const GLOSSARY_META = {
  model: "fake-model",
  promptId: "glossary",
  promptVersion: "1",
};

function makeGlossaryAI(
  handler = async () => ({ glossary: GLOSSARY, meta: GLOSSARY_META }),
): FakeTutorAI {
  return new FakeTutorAI(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    handler,
  );
}

let dataDir: string;
let store: CourseStore;
let tutorAI: FakeTutorAI;
let service: CourseService;
let currentTime: Date;
let generationLock: InMemoryGenerationLock;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-courses-"));
  store = createFileCourseStore(dataDir);
  tutorAI = new FakeTutorAI();
  generationLock = new InMemoryGenerationLock();
  currentTime = CREATED_AT;
  service = createCourseService({
    store,
    tutorAI,
    generationLock,
    newId: () => COURSE_ID,
    now: () => currentTime,
  });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

const input: CreateCourseInput = {
  technology: "Kafka",
  profile: { level: "beginner", goal: "能判断项目里何时该用" },
};

describe("CourseService", () => {
  it("creates and persists a course with generated outline metadata", async () => {
    const expected = makeOutlineResult();

    const course = await service.create(input);

    expect(course).toEqual({
      schemaVersion: 1,
      id: COURSE_ID,
      technology: "Kafka",
      profile: input.profile,
      outline: expected.outline,
      outlineMeta: expected.meta,
      progress: { currentUnitId: "problem", completedUnits: [] },
      createdAt: CREATED_AT.toISOString(),
      updatedAt: CREATED_AT.toISOString(),
    });
    expect(await store.readCourse(COURSE_ID)).toEqual(course);
    expect(tutorAI.outlineCalls).toHaveLength(1);
    expect(tutorAI.outlineCalls[0]?.input).toEqual(input);
    expect(await service.list()).toEqual({ courses: [course], warnings: [] });
  });

  it("applies the default empty learning goal before calling the AI", async () => {
    const course = await service.create({
      technology: "Kafka",
      profile: { level: "beginner" },
    } as CreateCourseInput);

    expect(course.profile.goal).toBe("");
    expect(tutorAI.outlineCalls[0]?.input.profile.goal).toBe("");
  });

  it("creates the initial glossary together with the course", async () => {
    const ids = [COURSE_ID, "event-glossary-created-0001"];
    const ai = makeGlossaryAI();
    const glossaryService = createCourseService({
      store,
      tutorAI: ai,
      generationLock,
      newId: () => {
        const id = ids.shift();
        if (!id) throw new Error("unexpected extra id");
        return id;
      },
      now: () => currentTime,
    });

    const course = await glossaryService.create(input);

    expect(course.id).toBe(COURSE_ID);
    expect(ai.glossaryCalls).toHaveLength(1);
    expect(
      ai.glossaryCalls[0]?.input.units.every(
        (unit) => unit.explanation === null,
      ),
    ).toBe(true);
    const events = await store.readEvents(COURSE_ID);
    expect(events.events).toHaveLength(1);
    const glossary = events.events[0];
    expect(glossary?.type).toBe("glossary");
    if (glossary?.type === "glossary") {
      expect(glossary.data.terms).toEqual(GLOSSARY.terms);
      expect(glossary.data.sourceFingerprint).toBe(
        glossarySourceFingerprint(buildGlossarySource(course, [])),
      );
    }
  });

  it("still creates the course when the initial glossary generation fails", async () => {
    const glossaryService = createCourseService({
      store,
      generationLock,
      tutorAI: makeGlossaryAI(async () => {
        throw new ModelError("provider", "模型服务调用失败。");
      }),
      newId: () => COURSE_ID,
      now: () => currentTime,
    });

    const course = await glossaryService.create(input);

    expect(course.id).toBe(COURSE_ID);
    expect((await store.readEvents(COURSE_ID)).events).toEqual([]);
    expect((await store.listCourses()).courses).toHaveLength(1);
  });

  it("does not create the course when the initial glossary generation is aborted", async () => {
    const controller = new AbortController();
    const glossaryService = createCourseService({
      store,
      generationLock,
      tutorAI: makeGlossaryAI(async () => {
        controller.abort();
        throw new ModelError("aborted", "模型请求已取消。");
      }),
      newId: () => COURSE_ID,
      now: () => currentTime,
    });

    await expect(
      glossaryService.create(input, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(await store.listCourses()).toEqual({ courses: [], warnings: [] });
  });

  it("does not persist a course when outline generation fails", async () => {
    const failingService = createCourseService({
      store,
      generationLock,
      newId: () => COURSE_ID,
      tutorAI: new FakeTutorAI(async () => {
        throw new OutlineGenerationError(["sections: 不合法"]);
      }),
    });

    await expect(failingService.create(input)).rejects.toMatchObject({
      code: "outline_invalid",
    });
    expect(await store.listCourses()).toEqual({ courses: [], warnings: [] });
  });

  it("rejects invalid create input before calling the AI", async () => {
    await expect(
      service.create({
        technology: "",
        profile: { level: "beginner", goal: "" },
      }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(tutorAI.outlineCalls).toHaveLength(0);
    expect(await store.listCourses()).toEqual({ courses: [], warnings: [] });
  });

  it("updates outline sections only before learning content exists", async () => {
    const course = await service.create(input);
    const editedSections = course.outline.sections.map((section, index) =>
      index === 0 ? { ...section, title: "新的问题单元标题" } : section,
    );
    currentTime = UPDATED_AT;

    const updated = await service.updateOutline(COURSE_ID, {
      sections: editedSections,
    });

    expect(updated?.outline.sections[0]?.title).toBe("新的问题单元标题");
    expect(updated?.outlineMeta).toEqual(course.outlineMeta);
    expect(updated?.createdAt).toBe(course.createdAt);
    expect(updated?.updatedAt).toBe(UPDATED_AT.toISOString());

    await store.appendEvent(COURSE_ID, makeExplanationEvent("problem"));
    const lockError = await service
      .updateOutline(COURSE_ID, { sections: course.outline.sections })
      .catch((caught: unknown) => caught);
    expect(lockError).toBeInstanceOf(ServiceError);
    expect(lockError).toMatchObject({ code: "outline_locked" });

    expect((await service.get(COURSE_ID))?.outline.sections[0]?.title).toBe(
      "新的问题单元标题",
    );
  });

  it("blocks outline edits and deletion while the course is generating", async () => {
    const course = await service.create(input);
    const lease = generationLock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();

    await expect(
      service.updateOutline(COURSE_ID, {
        sections: course.outline.sections,
      }),
    ).rejects.toMatchObject({
      name: "ServiceError",
      code: "generation_in_progress",
    });
    await expect(service.delete(COURSE_ID)).rejects.toMatchObject({
      name: "ServiceError",
      code: "generation_in_progress",
    });

    lease?.release();
    expect(await service.get(COURSE_ID)).not.toBeNull();
  });

  it("updates progress even while the generation lock is held", async () => {
    await service.create(input);
    const lease = generationLock.tryAcquire(COURSE_ID);
    expect(lease).not.toBeNull();

    const updated = await service.updateState(COURSE_ID, {
      currentUnitId: "mechanism",
      completedUnits: ["problem"],
    });

    expect(updated?.progress).toEqual({
      currentUnitId: "mechanism",
      completedUnits: ["problem"],
    });
    expect((await store.readCourse(COURSE_ID))?.progress).toEqual({
      currentUnitId: "mechanism",
      completedUnits: ["problem"],
    });
    const detail = await service.getDetail(COURSE_ID);
    expect(detail?.progress.currentUnitId).toBe("mechanism");
    expect(detail?.progress.completedUnits).toEqual(["problem"]);
    expect(detail?.progress.units.find((unit) => unit.unitId === "problem")?.completed).toBe(
      true,
    );
    lease?.release();
  });

  it("returns no result for missing courses and reports whether deletion happened", async () => {
    const missingId = "course-missing-0001";
    expect(await service.get(missingId)).toBeNull();
    expect(
      await service.updateOutline(missingId, {
        sections: makeOutlineResult().outline.sections,
      }),
    ).toBeNull();
    expect(await service.delete(missingId)).toBe(false);

    await service.create(input);
    expect(await service.delete(COURSE_ID)).toBe(true);
    expect(await service.delete(COURSE_ID)).toBe(false);
    expect(await service.get(COURSE_ID)).toBeNull();
  });
});
