import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileJobPlanStore } from "../../src/server/store/index.js";
import { makeJobPlan } from "./fixtures.js";

let dataDir: string;
let store: FileJobPlanStore;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "tech-tutor-job-plan-store-"));
  store = new FileJobPlanStore(dataDir);
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function planFile(planId: string): string {
  return path.join(dataDir, "job-plans", planId, "plan.json");
}

describe("FileJobPlanStore", () => {
  it("creates, reads, lists and deletes a job plan", async () => {
    const plan = makeJobPlan();
    await store.create(plan);

    expect(await store.read(plan.id)).toEqual(plan);
    expect(await store.list()).toEqual({ plans: [plan], warnings: [] });

    expect(await store.delete(plan.id)).toBe(true);
    expect(await store.read(plan.id)).toBeNull();
    expect(await store.delete(plan.id)).toBe(false);
  });

  it("sorts plans by update time and saves updates", async () => {
    const older = makeJobPlan("job-plan-0001", {
      updatedAt: "2026-12-15T00:00:00.000Z",
    });
    const newer = makeJobPlan("job-plan-0002", {
      updatedAt: "2026-12-16T00:00:00.000Z",
    });
    await store.create(older);
    await store.create(newer);

    expect((await store.list()).plans.map((plan) => plan.id)).toEqual([
      "job-plan-0002",
      "job-plan-0001",
    ]);

    const updated = makeJobPlan(older.id, {
      updatedAt: "2026-12-17T00:00:00.000Z",
      level: "advanced",
    });
    await store.save(updated);
    expect(await store.read(older.id)).toEqual(updated);
    expect((await store.list()).plans[0]?.id).toBe(older.id);
  });

  it("rejects duplicate creation and saves to missing plans", async () => {
    const plan = makeJobPlan();
    await store.create(plan);
    await expect(store.create(plan)).rejects.toMatchObject({
      code: "job_plan_exists",
    });
    expect(await store.read(plan.id)).toEqual(plan);

    await expect(
      store.save(makeJobPlan("job-plan-missing")),
    ).rejects.toMatchObject({ code: "job_plan_not_found" });
  });

  it("validates IDs and rejects path traversal", async () => {
    await expect(store.read("../escape")).rejects.toMatchObject({
      code: "invalid_id",
    });
    await expect(store.delete("UPPERCASE-ID")).rejects.toMatchObject({
      code: "invalid_id",
    });
  });

  it("reports corrupt plans during listing and reading", async () => {
    const valid = makeJobPlan();
    await store.create(valid);

    const corruptId = "job-plan-0002";
    await mkdir(path.join(dataDir, "job-plans", corruptId), {
      recursive: true,
    });
    await writeFile(planFile(corruptId), "{broken", "utf8");

    const list = await store.list();
    expect(list.plans).toEqual([valid]);
    expect(list.warnings).toEqual([
      {
        code: "corrupt_job_plan",
        file: `job-plans/${corruptId}/plan.json`,
        message: "plan.json 不是合法 JSON",
      },
    ]);

    await expect(store.read(corruptId)).rejects.toMatchObject({
      code: "job_plan_corrupt",
    });
  });

  it("rejects a file whose ID does not match its directory", async () => {
    const plan = makeJobPlan();
    await store.create(plan);
    await writeFile(
      planFile(plan.id),
      JSON.stringify(makeJobPlan("job-plan-0009")),
      "utf8",
    );

    await expect(store.read(plan.id)).rejects.toMatchObject({
      code: "job_plan_corrupt",
    });
    const list = await store.list();
    expect(list.plans).toEqual([]);
    expect(list.warnings[0]?.message).toBe("plan.json 的 ID 与目录不一致");
  });

  it("writes valid JSON atomically and tolerates a missing plans directory", async () => {
    expect(await store.list()).toEqual({ plans: [], warnings: [] });
    const plan = makeJobPlan();
    await store.create(plan);
    const raw = await readFile(planFile(plan.id), "utf8");
    expect(JSON.parse(raw)).toEqual(plan);
    expect(raw.endsWith("\n")).toBe(true);
  });
});
