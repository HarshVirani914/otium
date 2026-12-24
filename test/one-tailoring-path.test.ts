// Tailoring has one path: documents are written from an approved base CV, and without one the job
// waits for the user. No setting chooses another writer.

import assert from "node:assert/strict";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { openCoreDatabase } from "../src/core/db.ts";
import { DEFINITIONS } from "../src/settings/definitions.ts";
import { FAKE_CV } from "./core-apply-kit.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";
import { tempDir } from "./temp.ts";

async function build(give: Awaited<ReturnType<typeof tailoringCore>>["give"]) {
  const task = (await give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: ["Python experience"] } });
  await on("run_cv", { command: "fit" });
  await on("record_fit", { judgements: [], verdict: "apply", reason: "fits" });
  return { jobId: task.jobId as string, chain: await on("build_application") };
}

test("once no base CV is approved the job waits for the user and nothing is written", async (t) => {
  const { give, data } = await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV } });
  // Autopilot takes no job without one, so it goes after the job was taken; no command deletes the last.
  const db = openCoreDatabase(data);
  db.exec("DELETE FROM core_base_cvs");
  db.close();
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

test("a writer that fails stops the build with its reason, and no letter is left to send", async (t) => {
  const dir = tempDir(t, "otium-writer-down-");
  const command = join(dir, "down.sh");
  writeFileSync(command, '#!/bin/bash\necho "Not logged in · Please run /login"; exit 1\n');
  chmodSync(command, 0o755);
  const { give } = await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV, AUTOPILOT_CLAUDE_COMMAND: command } });
  const { chain } = await build(give);
  assert.deepEqual([chain["ok"], chain["failed"]], [false, "select"]);
  assert.match(chain["steps"][0].output, /The writer could not write the documents: Claude Code is not signed in/);
  assert.equal(chain["written"].some((f: string) => f.endsWith("cover-letter.json")), false);
});
