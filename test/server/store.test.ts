import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LearningEvent } from "../../src/shared/index.js";
import { FileCourseStore } from "../../src/server/store/index.js";
import {
  makeCheckDefinitionEvent,
  makeCheckSkipEvent,
  makeChatEvent,
  makeCourse,
  makeExplanationEvent,
} from "./fixtures.js";

let dataDir: string;
let store: FileCourseStore;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-store-"));
  store = new FileCourseStore(dataDir);
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function courseFile(courseId: string, fileName: string): string {
  return path.join(dataDir, "courses", courseId, fileName);
}

describe("FileCourseStore", () => {
  it("creates, reads, lists and deletes a course", async () => {
    const course = makeCourse();
    await store.createCourse(course);

    expect(await store.readCourse(course.id)).toEqual(course);
    expect(await store.listCourses()).toEqual({ courses: [course], warnings: [] });
    expect(await store.readEvents(course.id)).toEqual({ events: [], warnings: [] });

    expect(await store.deleteCourse(course.id)).toBe(true);
    expect(await store.readCourse(course.id)).toBeNull();
    expect(await store.deleteCourse(course.id)).toBe(false);
  });

  it("rejects duplicate creation without replacing the original file", async () => {
    const course = makeCourse();
    await store.createCourse(course);

    await expect(store.createCourse({ ...course, updatedAt: "2026-12-16T00:00:00.000Z" })).rejects.toMatchObject({
      code: "course_exists",
    });
    expect(await store.readCourse(course.id)).toEqual(course);
  });

  it("validates incoming courses and IDs", async () => {
    const course = makeCourse();
    const invalidCourse = {
      ...course,
      outline: { ...course.outline, sections: [] },
    };

    await expect(store.createCourse(invalidCourse)).rejects.toMatchObject({
      code: "invalid_course",
    });
    expect(await store.readCourse(course.id)).toBeNull();

    await expect(store.readCourse("../escape")).rejects.toMatchObject({ code: "invalid_id" });
    await expect(store.deleteCourse("UPPERCASE-ID")).rejects.toMatchObject({
      code: "invalid_id",
    });
  });

  it("saves updates and refuses to overwrite a corrupt course file", async () => {
    const course = makeCourse();
    await store.createCourse(course);

    const updated = makeCourse(course.id, {
      updatedAt: "2026-12-16T00:00:00.000Z",
      progress: { currentUnitId: "model", completedUnits: ["problem"] },
    });
    await store.saveCourse(updated);
    expect(await store.readCourse(course.id)).toEqual(updated);

    const file = courseFile(course.id, "course.json");
    await writeFile(file, "{broken", "utf8");

    await expect(store.readCourse(course.id)).rejects.toMatchObject({ code: "course_corrupt" });
    await expect(store.saveCourse(course)).rejects.toMatchObject({ code: "course_corrupt" });
    await expect(
      store.appendEvent(course.id, makeExplanationEvent("problem")),
    ).rejects.toMatchObject({ code: "course_corrupt" });
    expect(await readFile(file, "utf8")).toBe("{broken");
  });

  it("warns about a corrupt course during listing but still returns valid courses", async () => {
    const valid = makeCourse();
    await store.createCourse(valid);

    const corruptId = randomUUID();
    await mkdir(path.join(dataDir, "courses", corruptId), { recursive: true });
    await writeFile(courseFile(corruptId, "course.json"), "{broken", "utf8");

    const result = await store.listCourses();
    expect(result.courses.map((course) => course.id)).toEqual([valid.id]);
    expect(result.warnings).toEqual([
      {
        code: "corrupt_course",
        file: `courses/${corruptId}/course.json`,
        message: expect.any(String),
      },
    ]);
  });

  it("appends hand and self-check events and reads them in order", async () => {
    const course = makeCourse();
    await store.createCourse(course);

    const events = [
      makeExplanationEvent("problem"),
      makeCheckDefinitionEvent("problem"),
      makeCheckSkipEvent("problem"),
      makeChatEvent("problem"),
    ];
    for (const event of events) {
      await store.appendEvent(course.id, event);
    }

    expect(await store.readEvents(course.id)).toEqual({ events, warnings: [] });
  });

  it("skips corrupt event lines with warnings", async () => {
    const course = makeCourse();
    await store.createCourse(course);

    const valid = makeExplanationEvent("problem");
    const invalidShape = JSON.stringify({
      ...makeExplanationEvent("problem"),
      type: "unknown.event",
    });
    const file = courseFile(course.id, "activities.jsonl");
    await writeFile(
      file,
      `${JSON.stringify(valid)}\n{broken json\n${invalidShape}\n`,
      "utf8",
    );

    const result = await store.readEvents(course.id);
    expect(result.events).toEqual([valid]);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toMatchObject({ code: "corrupt_event", line: 2 });
    expect(result.warnings[1]).toMatchObject({ code: "corrupt_event", line: 3 });
  });

  it("serializes concurrent appends and course saves", async () => {
    const course = makeCourse();
    await store.createCourse(course);

    const events = Array.from({ length: 30 }, (_, index) =>
      makeExplanationEvent(
        "problem",
        randomUUID(),
        new Date(Date.UTC(2026, 11, 15, 0, 0, index)).toISOString(),
      ),
    );
    const saved = makeCourse(course.id, {
      updatedAt: "2026-12-16T00:00:00.000Z",
      progress: { currentUnitId: "model", completedUnits: ["problem"] },
    });

    await Promise.all([
      ...events.map((event) => store.appendEvent(course.id, event)),
      store.saveCourse(saved),
    ]);

    const read = await store.readEvents(course.id);
    expect(read.events).toHaveLength(30);
    expect(new Set(read.events.map((event) => event.id)).size).toBe(30);
    expect(read.warnings).toEqual([]);
    expect(await store.readCourse(course.id)).toEqual(saved);

    const files = await readdir(path.join(dataDir, "courses", course.id));
    expect(files.sort()).toEqual(["activities.jsonl", "course.json"]);
  });

  it("rejects invalid events and events for missing courses", async () => {
    const course = makeCourse();
    await store.createCourse(course);

    await expect(
      store.appendEvent(course.id, { type: "unknown" } as unknown as LearningEvent),
    ).rejects.toMatchObject({ code: "invalid_event" });
    expect(await store.readEvents(course.id)).toEqual({ events: [], warnings: [] });

    await expect(
      store.appendEvent(randomUUID(), makeExplanationEvent("problem")),
    ).rejects.toMatchObject({ code: "course_not_found" });
  });
});
