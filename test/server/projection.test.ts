import { describe, expect, it } from "vitest";
import {
  toClientLearningEvent,
  toClientLearningEvents,
} from "../../src/server/projection.js";
import {
  makeCheckDefinitionEvent,
  makeChatEvent,
  makeExampleEvent,
  makeExplanationEvent,
  makeTaskDefinitionEvent,
} from "./fixtures.js";

describe("client event projection", () => {
  it("removes hidden reference points from check definitions", () => {
    const event = makeCheckDefinitionEvent("problem");
    if (event.type !== "check.definition") throw new Error("unexpected event type");

    const projected = toClientLearningEvent(event);
    if (projected.type !== "check.definition") {
      throw new Error("unexpected projected type");
    }

    expect(projected.data).toEqual({
      checkId: event.data.checkId,
      question: event.data.question,
      criteria: event.data.criteria,
    });
    expect("referencePoints" in projected.data).toBe(false);

    const serialized = JSON.stringify(projected);
    expect(serialized).not.toContain("referencePoints");
    for (const point of event.data.referencePoints) {
      expect(serialized).not.toContain(point);
    }
  });

  it("keeps the client-visible event types intact", () => {
    const events = [
      makeExplanationEvent("problem"),
      makeChatEvent("problem"),
    ];
    expect(toClientLearningEvents(events)).toEqual(events);
  });

  it("removes hidden reference points from task definitions", () => {
    const event = makeTaskDefinitionEvent("problem");
    if (event.type !== "task.definition") {
      throw new Error("unexpected event type");
    }

    const projected = toClientLearningEvent(event);
    if (projected.type !== "task.definition") {
      throw new Error("unexpected projected type");
    }

    expect(projected.data).toEqual({
      taskId: event.data.taskId,
      title: event.data.title,
      goal: event.data.goal,
      deliverable: event.data.deliverable,
      constraints: event.data.constraints,
      hints: event.data.hints,
      criteria: event.data.criteria,
    });
    expect("referencePoints" in projected.data).toBe(false);
    const serialized = JSON.stringify(projected);
    for (const point of event.data.referencePoints) {
      expect(serialized).not.toContain(point);
    }
  });

  it("keeps example events intact because they contain no hidden fields", () => {
    const event = makeExampleEvent("problem", "task-projection-0001");
    expect(toClientLearningEvent(event)).toEqual(event);
  });
});
