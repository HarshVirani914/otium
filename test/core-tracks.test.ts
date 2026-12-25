// How far each application got, as the Applications page shows it: found, written, sent, arrived,
// answered, and where it stands. "Arrived" is only ever said with proof.

import assert from "node:assert/strict";
import { test } from "node:test";

import { applyingCore, clickSubmit, confirmationOf } from "./core-apply-kit.ts";
import type { TaskKit } from "./core-tasks-kit.ts";

const STEPS = ["found", "written", "sent", "arrived", "answered"] as const;

const trackOf = async (give: TaskKit["give"], jobId: string): Promise<Record<string, any>> => {
  const found = (await give("track_applications", {}, "dashboard"))["applications"].find((a: any) => a.id === jobId);
  assert.ok(found, `${jobId} is not listed`);
  return found;
};
const reached = (track: Record<string, any>): string[] => STEPS.filter((s) => track["steps"][s].done);

test("an application Otium works on is listed from the start, and arrives only with its proof", async (t) => {
  const { give, jobId, browser, core } = await applyingCore(t);
  const staged = await trackOf(give, jobId);
  assert.equal(staged["standing"], "in_progress");
  assert.deepEqual(reached(staged), ["found", "written"]);
  assert.ok(staged["steps"].found.at && staged["steps"].written.at);

  const task = (await give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  await on("count_step", { url: task.applyUrl });
  await on("ready_to_submit", { submit_ref: "e1" });
  clickSubmit(core, task.applyUrl);
  assert.deepEqual(reached(await trackOf(give, jobId)), ["found", "written", "sent"], "a click on Submit proves nothing");
  browser.show(confirmationOf(task.applyUrl));
  await on("record_submission");
  await on("report_task", { outcome: "done" });
  const sent = await trackOf(give, jobId);
  assert.deepEqual([sent["standing"], sent["proofLevel"], reached(sent)], ["arrived", "strong", ["found", "written", "sent", "arrived"]]);

  await give("update_application", { job_id: jobId, status: "Rejected" }, "dashboard");
  const answered = await trackOf(give, jobId);
  assert.deepEqual([answered["standing"], reached(answered)], ["answered", [...STEPS]]);
});

test("an application sent without a confirmation has no proof yet, and says until when Otium watches for it", async (t) => {
  const { give, jobId, core } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  await on("ready_to_submit", { submit_ref: "e1" });
  clickSubmit(core, task.applyUrl);
  await on("report_task", { outcome: "failed", reason: "the page went blank" });
  const track = await trackOf(give, jobId);
  assert.deepEqual([track["standing"], track["steps"].arrived], ["no_proof", { done: false, at: null }]);
  assert.ok(Date.parse(track["watchedUntil"]) > Date.parse(track["steps"].sent.at));
});

test("an application the user made is sent on their word, and is not said to have arrived", async (t) => {
  const { give } = await applyingCore(t);
  const { job } = await give("add_application", { company: "Nordlicht Labs", role: "Data Engineer", url: "" }, "dashboard");
  const track = await trackOf(give, job.id);
  assert.deepEqual([track["standing"], track["channel"], track["steps"].sent.done, track["steps"].arrived.done], ["no_proof", "manual", true, false]);
  await give("update_application", { job_id: job.id, status: "Withdrawn" }, "dashboard");
  assert.equal((await trackOf(give, job.id))["standing"], "over");
});

test("a job that waits for the user or was skipped is listed with where it stopped and why", async (t) => {
  const { give, jobId } = await applyingCore(t);
  const task = (await give("next_task"))["task"];
  await give("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA" });
  const waits = await trackOf(give, jobId);
  assert.deepEqual([waits["standing"], waits["stoppedAt"], waits["questions"]], ["needs_you", "applying", []]);
  assert.match(waits["why"], /CAPTCHA/);
  await give("skip_job", { job_id: jobId }, "dashboard");
  const skipped = await trackOf(give, jobId);
  assert.deepEqual([skipped["standing"], reached(skipped)], ["skipped", ["found", "written"]]);
});
