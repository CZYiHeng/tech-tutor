import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  entityIdSchema,
  InMemoryActivityRegistry,
  isoTimestampSchema,
  learningEventSchema,
  unitKindSchema,
  type ActivityRegistryEntry,
  type LearningEvent,
} from "../../src/shared/index.js";
import {
  toClientLearningEvent,
  toClientLearningEvents,
} from "../../src/server/projection.js";
import { FileCourseStore } from "../../src/server/store/index.js";
import {
  makeCourse,
  makeExplanationEvent,
} from "./fixtures.js";

const testActivityDataSchema = z
  .object({
    publicNote: z.string().min(1),
    hiddenMarker: z.string().min(1),
  })
  .strict();

const testActivityEventSchema = z
  .object({
    id: entityIdSchema,
    at: isoTimestampSchema,
    unitId: unitKindSchema,
    type: z.literal("test.activity"),
    data: testActivityDataSchema,
  })
  .strict();

const testClientActivityEventSchema = z
  .object({
    id: entityIdSchema,
    at: isoTimestampSchema,
    unitId: unitKindSchema,
    type: z.literal("test.activity"),
    data: z.object({ publicNote: z.string().min(1) }).strict(),
  })
  .strict();

type TestActivityEvent = z.infer<typeof testActivityEventSchema>;
type TestClientActivityEvent = z.infer<typeof testClientActivityEventSchema>;
type StoredEvent = LearningEvent | TestActivityEvent;

interface TestActivityDefinition extends ActivityRegistryEntry {
  readonly type: "test.activity";
  readonly eventSchema: z.ZodType<TestActivityEvent>;
  readonly clientSchema: z.ZodType<TestClientActivityEvent>;
  readonly project: (event: TestActivityEvent) => unknown;
}

const testActivity: TestActivityDefinition = {
  type: "test.activity",
  eventSchema: testActivityEventSchema,
  clientSchema: testClientActivityEventSchema,
  project: (event) => ({
    id: event.id,
    at: event.at,
    unitId: event.unitId,
    type: event.type,
    data: { publicNote: event.data.publicNote },
  }),
};

const extendedEventSchema = z.union([
  learningEventSchema,
  testActivityEventSchema,
]);

let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-extension-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeTestActivityEvent(): TestActivityEvent {
  return testActivityEventSchema.parse({
    id: randomUUID(),
    at: "2026-12-15T00:00:00.000Z",
    unitId: "problem",
    type: "test.activity",
    data: {
      publicNote: "这是活动公开内容",
      hiddenMarker: "只应保留在服务端",
    },
  });
}

describe("test-only activity extension", () => {
  it("registers a test-only activity definition", () => {
    const registry = new InMemoryActivityRegistry<TestActivityDefinition>();
    registry.register(testActivity);

    expect(registry.get("test.activity")).toBe(testActivity);
    expect(registry.list()).toEqual([testActivity]);
    expect(() => registry.register(testActivity)).toThrow(/已注册/);
  });

  it("stores and reads a test-only activity alongside existing events", async () => {
    const store = new FileCourseStore<StoredEvent>(dataDir, {
      eventSchema: extendedEventSchema,
    });
    const course = makeCourse();
    const explanation = makeExplanationEvent("problem");
    const testEvent = makeTestActivityEvent();
    await store.createCourse(course);

    await store.appendEvent(course.id, explanation);
    await store.appendEvent(course.id, testEvent);

    expect(await store.readEvents(course.id)).toEqual({
      events: [explanation, testEvent],
      warnings: [],
    });

    await expect(
      store.appendEvent(course.id, {
        ...testEvent,
        data: { publicNote: "缺少服务端字段" },
      } as unknown as StoredEvent),
    ).rejects.toMatchObject({ code: "invalid_event" });
  });

  it("keeps the production default store closed to the test-only event", async () => {
    const store = new FileCourseStore(dataDir);
    const course = makeCourse();
    await store.createCourse(course);

    await expect(
      store.appendEvent(
        course.id,
        makeTestActivityEvent() as unknown as LearningEvent,
      ),
    ).rejects.toMatchObject({ code: "invalid_event" });
    expect(await store.readEvents(course.id)).toEqual({
      events: [],
      warnings: [],
    });
  });

  it("projects the test-only activity through an injected projector", () => {
    const testEvent = makeTestActivityEvent();
    expect(testActivity.clientSchema.safeParse(testEvent).success).toBe(false);

    const events: StoredEvent[] = [
      makeExplanationEvent("problem"),
      testEvent,
    ];
    const projected = toClientLearningEvents(events, (event) => {
      if (event.type === "test.activity") {
        return testActivity.clientSchema.parse(testActivity.project(event));
      }
      const clientEvent = toClientLearningEvent(event);
      return clientEvent;
    });

    expect(projected).toHaveLength(2);
    expect(projected[0]).toEqual(events[0]);
    const visible = projected[1];
    if (!visible || visible.type !== "test.activity") {
      throw new Error("test activity was not projected");
    }
    expect(visible.data).toEqual({ publicNote: "这是活动公开内容" });
    expect(JSON.stringify(projected)).not.toContain("只应保留在服务端");
    expect(JSON.stringify(projected)).not.toContain("hiddenMarker");
  });
});
