import { describe, expect, it } from "vitest";
import { InMemoryGenerationLock } from "../../src/server/services/generation-lock.js";

describe("InMemoryGenerationLock", () => {
  it("allows one lease per course and releases it idempotently", () => {
    const lock = new InMemoryGenerationLock();

    const first = lock.tryAcquire("course-test-0001");
    expect(first).not.toBeNull();
    expect(lock.tryAcquire("course-test-0001")).toBeNull();
    expect(lock.tryAcquire("course-test-0002")).not.toBeNull();

    first?.release();
    first?.release();
    const second = lock.tryAcquire("course-test-0001");
    expect(second).not.toBeNull();
    second?.release();
  });
});
