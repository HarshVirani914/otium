// A staged job applied through commands only: the one clearance to submit, the proof, closed
// postings before tailoring and on the application page, and what carries into the next run.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { applyingCore, confirmationOf, FAKE_CV, clickSubmit } from "./core-apply-kit.ts";
import { tailoringCore } from "./core-tasks-kit.ts";

/** An application site where every posting is open until the test closes it. */
async function site(t: TestContext) {
  const closed = new Set<string>();
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    res.writeHead([...closed].some((part) => req.url?.includes(part)) ? 404 : 200).end("posting");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => void server.close());
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, closed, asked };
}

const STAGES = (record: Record<string, any>): string[] => record["stages"].map((s: any) => s.stage);

test("a staged job is applied: one clearance to submit, the proof, applied in the ledger with its folder and proof", async (t) => {
  const { give, jobId, browser, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  assert.deepEqual([task.kind, task.jobId, task.system, task.dryRun, task.submitClickedAt], ["apply", jobId, "greenhouse", false, null]);
  assert.ok(task.documents.documents.length > 0);
  assert.equal((await give("get_job", { job_id: jobId }))["progress"].state, "applying");
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  await assert.rejects(on("record_submission"), /never cleared to submit/);
  await assert.rejects(on("report_task", { outcome: "done" }), /not applied yet/);
  assert.equal((await on("count_step", { url: task.applyUrl }))["stop"], false);
  assert.equal((await on("ready_to_submit", { submit_ref: "e1" }))["submit"], true);
  await assert.rejects(on("record_submission"), /never sent/);
  // Before the click a clearance may be renewed, as when the page changed its refs.
  assert.equal((await on("ready_to_submit", { submit_ref: "e1" }))["submit"], true);
  clickSubmit(core, task.applyUrl);
  await assert.rejects(on("ready_to_submit", { submit_ref: "e1" }), /already clicked/);
  browser.show(task.applyUrl);
  await assert.rejects(on("record_submission"), /not greenhouse's confirmation/);
  browser.show(confirmationOf(task.applyUrl));
  await on("record_submission");
  const record = await on("report_task", { outcome: "done" });
  assert.deepEqual([record["progress"].state, record["job"].status], ["applied", "Submitted"]);
  const job = record["job"];
  assert.deepEqual([job.channel, job.folder.startsWith("applications/"), job.verdict !== "", job.notes.startsWith("Submitted by autopilot; proof: ")], ["autopilot", true, true, true]);
});

test("past the runbook's step cap the job gets no clearance to submit", async (t) => {
  const { give } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  let counted = await on("count_step", { url: task.applyUrl });
  for (let step = 0; step < 100 && !counted["stop"]; step++) counted = await on("count_step", { url: `${task.applyUrl}?step=${step}` });
  assert.equal(counted["stop"], true);
  await assert.rejects(on("ready_to_submit", { submit_ref: "e1" }), /past the step cap/);
});

test("after a clicked Submit a job that fails waits for its confirmation, then goes to the user, never back to be submitted again", async (t) => {
  const { give, jobId, core, pass, settle } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(core);
  await assert.rejects(give("report_task", { task_id: task.id, outcome: "closed", reason: "gone" }), /cannot be reported closed/);
  const record = await give("report_task", { task_id: task.id, outcome: "failed", reason: "the page crashed" });
  assert.equal(record["progress"].state, "unconfirmed");
  assert.match(record["progress"].why, /Submit was clicked/);
  await assert.rejects(give("hand_back_job", { job_id: jobId }), /not waiting for you/);
  assert.equal((await give("next_task"))["task"], null);
  pass(24 * 60);
  await settle(jobId, "needs_you");
  await give("hand_back_job", { job_id: jobId });
  const again = (await give("next_task"))["task"];
  assert.ok(again.submitClickedAt);
  await assert.rejects(give("ready_to_submit", { task_id: again.id, submit_ref: "e1" }), /already clicked/);
});

test("practice stops before Submit, and the job stays staged without being handed out again", async (t) => {
  const { give, jobId } = await applyingCore(t, { practice: true });
  const task = (await give("next_task"))["task"];
  assert.deepEqual(await give("ready_to_submit", { task_id: task.id, submit_ref: "e1" }), { submit: false, dryRun: true, clearedAt: null });
  const record = await give("report_task", { task_id: task.id, outcome: "done" });
  assert.deepEqual([record["progress"].state, record["job"].status !== "Submitted"], ["staged", true]);
  assert.equal(record["job"].id, jobId);
  assert.equal((await give("next_task"))["task"], null);
});

test("a posting found closed on the application page is dropped, and the next best job takes its slot", async (t) => {
  const { give, jobId, settle } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  const record = await give("report_task", { task_id: task.id, outcome: "closed", reason: "this job is no longer open" });
  assert.deepEqual([record["progress"].state, record["progress"].why, record["progress"].cause], ["closed", "this job is no longer open", "posting_closed"]);
  await settle(jobId, "closed");
  const next = (await give("next_task"))["task"];
  assert.equal(next.kind, "tailor");
  assert.notEqual(next.jobId, jobId);
});

test("a posting read more than 6 hours earlier is checked before tailoring: a closed one is dropped and replaced", async (t) => {
  const applications = await site(t);
  const { give, settle, pass, env } = await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV } });
  env["AUTOPILOT_GREENHOUSE_BOARDS"] = applications.origin;
  const jobId = (await give("get_autopilot"))["jobs"][0].id as string;
  const { url } = (await give("get_job", { job_id: jobId }))["job"];
  applications.closed.add(new URL(url).pathname);
  pass(7 * 60);
  assert.equal((await give("next_task"))["task"], null, "a stale posting is not handed out unchecked");
  const record = await settle(jobId, "closed");
  assert.match(record["progress"].why, /^posting closed: /);
  let task: Record<string, any> | null = null;
  for (const end = Date.now() + 10_000; Date.now() < end && !task; await sleep(20)) {
    await settle(jobId, "closed");
    task = (await give("next_task"))["task"];
  }
  assert.ok(task && task["jobId"] !== jobId);
  assert.equal((await give("get_job", { job_id: task["jobId"] }))["stages"].at(-1).produced.checked, true);
});

test("a posting read a moment ago is not checked again before tailoring", async (t) => {
  const applications = await site(t);
  const { give, env } = await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV } });
  env["AUTOPILOT_GREENHOUSE_BOARDS"] = applications.origin;
  const task = (await give("next_task"))["task"];
  const record = await give("get_job", { job_id: task.jobId });
  assert.deepEqual([STAGES(record).at(-1), record["stages"].at(-1).produced.checked], ["checked_open", false]);
  assert.deepEqual(applications.asked, []);
});

