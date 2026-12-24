// The checker's reading of the core: what Autopilot applied, what waits for the user and why, and
// what the night recorded, in the words the acceptance criteria judge.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readPipeline } from "../src/acceptance/core-state.ts";
import { whatIsLeft } from "../src/acceptance/left.ts";
import { autopilotKit, MONDAY } from "./autopilot-kit.ts";
import { applyingCore, clickSubmit, confirmationOf } from "./core-apply-kit.ts";

test("a directory without a core database has no run", () => {
  const dir = mkdtempSync(join(tmpdir(), "acceptance-core-"));
  try {
    assert.deepEqual(readPipeline(dir), { run: null, jobs: [] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an applied job reads as submitted, with its drafts, discovery and apply URL", async (t) => {
  const { give, data, jobId, browser, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(core);
  browser.show(confirmationOf(task.applyUrl));
  await give("record_submission", { task_id: task.id });
  await give("report_task", { task_id: task.id, outcome: "done" });
  const record = readPipeline(data);
  assert.deepEqual([record.run?.status, record.run?.dryRun], ["finished", false]);
  const job = record.jobs.find((j) => j.jobId === jobId);
  assert.deepEqual([job?.state, job?.flagKind], ["submitted", null]);
  assert.ok(job?.applyUrl && job.sourceUrls.length > 0);
  assert.deepEqual(record.night?.drafts.map((d) => [d.jobId, d.verdict, d.commands["build"]]), [[jobId, "apply", 0]]);
  assert.equal(record.night?.discovery[0]?.outcome, "done");
});

test("a job that waits for the user reads with the kind of its flag", async (t) => {
  const { give, data, jobId } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA stands before Submit" });
  const job = readPipeline(data).jobs.find((j) => j.jobId === jobId);
  assert.deepEqual([job?.state, job?.flagKind], ["needs-you", "captcha"]);
});

test("a handed-back job no agent came to yet leaves the work unfinished", async (t) => {
  const { give, data, jobId } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("report_task", { task_id: task.id, outcome: "needs_you", reason: "a question nothing answers" });
  await give("hand_back_job", { job_id: jobId, reason: "answered" }, "dashboard");
  const record = readPipeline(data);
  assert.deepEqual([record.jobs.find((j) => j.jobId === jobId)?.state, record.run?.status], ["applying", "running"]);
});

test("the launcher learns whether an agent has work, Otium has, or nothing is left", async (t) => {
  const kit = await autopilotKit(t);
  const left = () => whatIsLeft(kit.data, "", "", new Date(MONDAY));
  assert.equal(left(), "none", "Autopilot is off");
  kit.find({});
  await kit.give("set_autopilot", { on: true, reason: "the test" });
  await kit.until(async () => left() === "task", "a task for an agent");
  const task = (await kit.agent("next_task"))["task"];
  assert.equal(left(), "working", "the agent holds the task");
  await kit.agent("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA stands before Submit" });
  assert.equal(left(), "none", "the job waits for the user");
});
