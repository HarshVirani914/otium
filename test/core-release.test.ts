// What the pipeline does with a tailored job by itself: the gate's skip, staging into the job's
// upload folder without asking, and the letter the user can read afterwards.

import assert from "node:assert/strict";
import { cpSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";

const LIBRARY = new URL("./fixtures/resumes/library", import.meta.url).pathname;
const ENV = { AUTOPILOT_CV_SCRIPT: new URL("./fixtures/fake-cv.mjs", import.meta.url).pathname };

/** A run of one job, tailored; `musts` are the posting's must-haves, every one of which the fake fit check covers unless it names something the profile lacks. */
async function tailored(t: TestContext, musts = ["Python experience"], verdict = "apply") {
  const kit = await tailoringCore(t, { batch: 1, env: ENV });
  cpSync(LIBRARY, join(kit.data, "library"), { recursive: true });
  const task = (await kit.give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: musts } });
  await on("run_cv", { command: "fit" });
  await on("record_fit", { judgements: [], verdict, reason: "fits", ...(verdict === "skip" ? { dealbreaker: "german" } : {}) });
  assert.equal((await on("build_application"))["ok"], true);
  await on("report_task", { outcome: "done" });
  return { ...kit, jobId: task.jobId as string };
}

const stagesOf = (record: Record<string, any>): string[] => record["stages"].map((s: any) => s.stage);

test("a job the gate skips gives its slot to the next best posting", async (t) => {
  const { give, settle, jobId } = await tailored(t, ["Python experience"], "skip");
  await settle(jobId, "skipped");
  const selected = (await give("list_postings"))["postings"].filter((p: any) => p.outcome === "selected");
  assert.equal(selected.length, 2, "the skipped job and the one that took its slot");
});

test("a job that passes the gate is staged into its upload folder without asking, on a system never applied through", async (t) => {
  const { settle, jobId, env } = await tailored(t);
  const record = await settle(jobId, "staged");
  assert.deepEqual(stagesOf(record).slice(-2), ["gated", "staged"]);
  assert.deepEqual(record["stages"].at(-2).produced, { passed: true, reasons: [], match: record["stages"].at(-2).produced.match });
  const produced = record["stages"].at(-1).produced;
  assert.equal(produced.system, "greenhouse");
  assert.equal(produced.folder, join(env["AUTOPILOT_STAGING"] as string, jobId));
  for (const name of produced.documents) assert.ok(existsSync(join(produced.folder, name)), name);
  assert.ok(existsSync(join(produced.folder, produced.anlagen)));
});

const LETTER = "meta: { company: Acme, role: Data Engineer, lang: en }\nbody:\n  blocks:\n    - lib: letter-techstaunch\n    - lib: closing-en\n";

test("the user reads a job's letter paragraph by paragraph, and nothing offers to edit it", async (t) => {
  const { give, settle, jobId, data } = await tailored(t);
  const record = await settle(jobId, "staged");
  const folder = join(data, record["stages"].find((s: any) => s.stage === "tailored").produced.folder);
  // A letter in the library's form is read only where no written page stands before it.
  rmSync(join(folder, "cover-letter.json"), { force: true });
  writeFileSync(join(folder, "cover-letter.content.yml"), LETTER);
  const shown = await give("get_letter", { job_id: jobId });
  assert.deepEqual(shown, { jobId, paragraphs: [{ index: 0, heading: "", text: "At TechStaunch I built services in Python for 9 months." }, { index: 1, heading: "", text: "I look forward to hearing from you." }] });
});
