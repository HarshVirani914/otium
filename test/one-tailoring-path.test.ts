// Tailoring has one path: documents are written from an approved base CV, and without one the job
// waits for the user. No setting chooses another writer.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DEFINITIONS } from "../src/settings/definitions.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";

async function build(give: Awaited<ReturnType<typeof tailoringCore>>["give"]) {
  const task = (await give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: FRONT_MATTER });
  await on("run_cv", { command: "fit" });
  await on("record_fit", { judgements: [], verdict: "apply", reason: "fits" });
  return { jobId: task.jobId as string, chain: await on("build_application") };
}

test("without an approved base CV the job waits for the user and nothing is written", async (t) => {
  const { give, data } = await tailoringCore(t, { batch: 1, base: false });
  const { jobId, chain } = await build(give);
  assert.equal(chain["ok"], false);
  const job = await give("get_job", { job_id: jobId });
  assert.equal(job["progress"].state, "needs_you", JSON.stringify(job["progress"]));
  assert.match(JSON.stringify(job), /Approve a base CV/);
  assert.equal(existsSync(join(data, "applications", (await give("get_job", { job_id: jobId }))["progress"].folder ?? "none", "cv.json")), false);
});

test("no setting chooses the writer", () => {
  assert.equal(DEFINITIONS.some((s) => s.key === "tailoring.mode"), false);
});
