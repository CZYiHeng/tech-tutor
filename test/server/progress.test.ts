import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { UNIT_KINDS, type Course } from "../../src/shared/index.js";
import { deriveCourseProgress } from "../../src/server/store/index.js";
import {
  makeCheckAttemptEvent,
  makeCheckDefinitionEvent,
  makeCheckSkipEvent,
  makeChatEvent,
  makeExplanationEvent,
  makeTaskAttemptEvent,
  makeTaskDefinitionEvent,
  makeTaskSkipEvent,
} from "./fixtures.js";

function progressCourse(progress: Course["progress"]): Pick<Course, "progress"> {
  return { progress };
}

describe("deriveCourseProgress", () => {
  it("returns all units in fixed order with initial states", () => {
    const view = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: ["model"] }),
      [],
    );

    expect(view.currentUnitId).toBe("problem");
    expect(view.completedUnits).toEqual(["model"]);
    expect(view.units.map((unit) => unit.unitId)).toEqual(UNIT_KINDS);
    expect(view.units.every((unit) => !unit.explanationAvailable)).toBe(true);
    expect(view.units.every((unit) => unit.checkStatus === "not_started")).toBe(true);
    expect(view.units.every((unit) => unit.attemptCount === 0)).toBe(true);
    expect(view.units.every((unit) => unit.taskStatus === "not_started")).toBe(true);
    expect(view.units.every((unit) => unit.taskAttemptCount === 0)).toBe(true);
    expect(view.units.every((unit) => unit.latestTaskId === null)).toBe(true);
    expect(view.units.find((unit) => unit.unitId === "model")?.completed).toBe(true);
  });

  it("tracks explanation, check definition and attempts", () => {
    const checkId = randomUUID();
    const events = [
      makeExplanationEvent("problem"),
      makeCheckDefinitionEvent("problem", checkId),
      makeCheckAttemptEvent("problem", checkId),
      makeCheckAttemptEvent("problem", checkId),
    ];
    const view = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: [] }),
      events,
    );
    const unit = view.units.find((item) => item.unitId === "problem");

    expect(unit).toMatchObject({
      explanationAvailable: true,
      checkStatus: "attempted",
      attemptCount: 2,
      latestCheckId: checkId,
    });
  });

  it("lets a later definition override an earlier skip", () => {
    const firstCheckId = randomUUID();
    const secondCheckId = randomUUID();
    const view = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: [] }),
      [
        makeCheckSkipEvent("problem", null),
        makeCheckDefinitionEvent("problem", firstCheckId),
        makeCheckSkipEvent("problem", firstCheckId),
        makeCheckDefinitionEvent("problem", secondCheckId),
      ],
    );
    const unit = view.units.find((item) => item.unitId === "problem");

    expect(unit).toMatchObject({
      checkStatus: "defined",
      attemptCount: 0,
      latestCheckId: secondCheckId,
    });
  });

  it("lets an attempt override a skip and keeps skips visible without attempts", () => {
    const checkId = randomUUID();
    const skipped = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: [] }),
      [makeCheckDefinitionEvent("problem", checkId), makeCheckSkipEvent("problem", checkId)],
    );
    expect(skipped.units.find((unit) => unit.unitId === "problem")?.checkStatus).toBe("skipped");

    const attempted = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: [] }),
      [
        makeCheckDefinitionEvent("problem", checkId),
        makeCheckSkipEvent("problem", checkId),
        makeCheckAttemptEvent("problem", checkId),
      ],
    );
    expect(attempted.units.find((unit) => unit.unitId === "problem")?.checkStatus).toBe(
      "attempted",
    );
  });

  it("ignores chat events for comprehension state", () => {
    const view = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: [] }),
      [makeChatEvent("problem")],
    );

    expect(view.units.find((unit) => unit.unitId === "problem")).toMatchObject({
      explanationAvailable: false,
      checkStatus: "not_started",
      attemptCount: 0,
    });
  });

  it("tracks task state independently from check state", () => {
    const taskId = randomUUID();
    const defined = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: [] }),
      [makeTaskDefinitionEvent("problem", taskId)],
    );
    expect(defined.units.find((unit) => unit.unitId === "problem")).toMatchObject({
      taskStatus: "defined",
      taskAttemptCount: 0,
      latestTaskId: taskId,
      checkStatus: "not_started",
      attemptCount: 0,
      latestCheckId: null,
    });

    const skippedThenAttempted = deriveCourseProgress(
      progressCourse({ currentUnitId: "problem", completedUnits: [] }),
      [
        makeTaskSkipEvent("problem"),
        makeTaskDefinitionEvent("problem", taskId),
        makeTaskSkipEvent("problem", taskId),
        makeTaskAttemptEvent("problem", taskId),
      ],
    );
    expect(
      skippedThenAttempted.units.find((unit) => unit.unitId === "problem"),
    ).toMatchObject({
      taskStatus: "attempted",
      taskAttemptCount: 1,
      latestTaskId: taskId,
      checkStatus: "not_started",
    });
  });
});
