// A selected job taken to tailored by an agent through commands only, over MCP on the real
// service. The CV commands are fakes with the real command line.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { autopilotService } from "./autopilot-service-kit.ts";
import { AGENT, startCore, switchAutopilotOn, type Surface } from "./core-kit.ts";
import { FRONT_MATTER } from "./core-tasks-kit.ts";

const JUDGEMENTS = [{ must: "Works well in a team", status: "have", evidence: "stories/techstaunch.yml#what_i_did" }];
const FIT = { judgements: JUDGEMENTS, verdict: "apply", reason: "fits" };

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

/** One job Autopilot took, and the task for it claimed. */
async function claimed(t: TestContext) {
  const kit = await startCore(t, await autopilotService(t));
  const { mcp, data } = kit;
  await switchAutopilotOn(kit);
  const task = (await done(mcp, "next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => done(mcp, command, { task_id: task.id, ...input });
  const refusal = async (command: string, input: Record<string, unknown> = {}) => (await mcp.give(command, { task_id: task.id, ...input })).refused ?? "";
  return { mcp, data, task, on, refusal };
}

test("a test playing the agent takes a selected job to tailored through commands only", async (t) => {
  const { data, task, on, refusal } = await claimed(t);
  const posting = await on("record_job_posting", { front_matter: FRONT_MATTER });
  assert.equal(posting["path"], join(task.folder, "job_posting.md"));
  assert.ok(existsSync(join(data, posting["path"])));
  assert.equal((await on("run_cv", { command: "fit" }))["ok"], true);
  await on("record_fit", FIT);
  assert.equal((await on("build_application"))["ok"], true);
  const record = await on("report_task", { outcome: "done" });
  assert.equal(record["progress"].state, "tailored");
  assert.equal(record["job"].status, "Drafting");
  assert.deepEqual(record["stages"].map((s: any) => s.stage), ["sourced", "scored", "selected", "checked_open", "tailored"]);
  const produced = record["stages"].at(-1).produced;
  assert.deepEqual([produced.folder, produced.verdict, produced.missing], [task.folder, "apply", ["Kubernetes in production"]]);
  assert.ok(record["events"].some((e: any) => e.kind === "task_reported" && e.who === `agent:${AGENT}`));
  assert.match(await refusal("report_task", { outcome: "done" }), /is done and no longer current/);
});

test("report done is refused until the posting, the fit and every check are there", async (t) => {
  const { task, on, refusal } = await claimed(t);
  assert.equal(await refusal("run_cv", { command: "fit" }), `Record the job posting of task ${task.id} first (record_job_posting).`);
  await on("record_job_posting", { front_matter: FRONT_MATTER });
  assert.match(await refusal("record_fit", FIT), /^Run fit .* until it passes/);
  await on("run_cv", { command: "fit" });
  assert.equal(await refusal("report_task", { outcome: "done" }), `Job ${task.jobId} is not tailored yet: the fit rows and verdict are not recorded; select has not run; build has not run; ats-check has not run.`);
  assert.equal(await refusal("report_task", { outcome: "failed" }), "A failed task needs a reason.");
});

test("report failed parks the job with the cause; retried, a new task goes on in the same folder", async (t) => {
  const { mcp, task, on } = await claimed(t);
  await on("record_job_posting", { front_matter: FRONT_MATTER });
  await on("run_cv", { command: "fit" });
  await on("record_fit", FIT);
  const parked = await on("report_task", { outcome: "failed", reason: "the build needs a photo" });
  assert.deepEqual([parked["progress"].state, parked["progress"].why], ["retrying", "the build needs a photo"]);
  assert.equal((await done(mcp, "next_task"))["task"], null);
  await done(mcp, "retry_job", { job_id: task.jobId });
  const again = (await done(mcp, "next_task"))["task"];
  assert.notEqual(again.id, task.id);
  assert.equal(again.folder, task.folder);
  assert.equal((await done(mcp, "build_application", { task_id: again.id }))["ok"], true);
  assert.equal((await done(mcp, "report_task", { task_id: again.id, outcome: "done" }))["progress"].state, "tailored");
});
