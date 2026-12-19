// The gate: a tailored job whose checks pass goes on to staging by itself, whatever its match
// band or system, and one whose checks fail waits in needs you with every reason, never sent as
// it is. The test tailors jobs through the agent's commands and reads what they show.

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { FAKE_CV, readyToStage, tailorNext } from "./core-apply-kit.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";

async function gating(t: TestContext) {
  const kit = await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV } });
  await readyToStage(kit.data);
  return kit;
}

const gateOf = (record: Record<string, any>): Record<string, any> => record["stages"].findLast((s: any) => s.stage === "gated").produced;

test("a job whose checks pass is staged without asking, even a weaker match on a system never applied through", async (t) => {
  const { settle, give } = await gating(t);
  const jobId = await tailorNext(give, ["Python experience", "Kubernetes in production"]);
  const record = await settle(jobId, "staged");
  assert.deepEqual(Object.keys(record["progress"]).sort(), ["cause", "state", "stoppedAt", "why"]);
  const gate = gateOf(record);
  assert.deepEqual([gate.passed, gate.reasons, gate.match.band], [true, [], "ask"]);
  assert.equal(record["job"].status, "Drafting");
});

test("a job whose checks fail waits in needs you with the reason, and is not handed back unchanged", async (t) => {
  const { settle, give } = await gating(t);
  const task = (await give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: ["Python experience"] } });
  await on("run_cv", { command: "fit" });
  await on("record_fit", { judgements: [], verdict: "apply", reason: "fits" });
  // A new number makes the sentence critical, which the checks hold.
  await on("propose_provisional", { item: { id: "p-new", kind: "bullet", story: "techstaunch", en: "Cut Python build time by 25%.", sources: ["stories/techstaunch.yml#what_i_did"] } });
  await on("build_application");
  await on("report_task", { outcome: "done" });

  const parked = await settle(task.jobId, "needs_you");
  assert.deepEqual([parked["progress"].stoppedAt, parked["job"].status], ["gated", "NeedsYou"]);
  assert.match(parked["progress"].why, /^the gate's checks failed: critical new text: p-new/);
  const gate = gateOf(parked);
  assert.equal(gate.passed, false);
  assert.match(gate.reasons.join("; "), /critical new text: p-new/);
  const waiting = (await give("list_needs_you", {}, "dashboard"))["jobs"];
  assert.deepEqual(waiting.map((w: any) => [w.job.id, Object.keys(w).sort()]), [[task.jobId, ["job", "stoppedAt", "why"]]]);

  await assert.rejects(give("hand_back_job", { job_id: task.jobId }, "dashboard"), { message: `Job ${task.jobId} failed the gate's checks, so it is not sent as it is. Apply yourself and drop it as already applied, or skip it.` });
  assert.equal((await give("skip_job", { job_id: task.jobId }, "dashboard"))["progress"].state, "skipped");
});

test("a cover letter the writer model wrote is held only for what its checks found", async () => {
  const { checkReasons } = await import("../src/gate/rules.ts");
  const passed = [
    { command: "check-truth", exitCode: 0, truth: null },
    { command: "ats-check", exitCode: 0 },
  ];
  const gate = (written: Parameters<typeof checkReasons>[0]["written"]) => checkReasons({ fit: null, commands: passed, proposals: [], written });
  assert.deepEqual(gate({ by: "rules" }), []);
  assert.deepEqual(gate({ by: "writer", checks: [{ check: "numbers", failures: [] }] }), []);
  assert.deepEqual(gate({ by: "writer", checks: [{ check: "numbers", failures: ["the number 99"] }, { check: "stock_phrases", failures: ["“thrilled”"] }] }), ["cover letter: the number 99", "cover letter: “thrilled”"]);
  assert.deepEqual(gate({ by: "writer" }), ["cover letter written by the model, not checked against the facts"]);
});
