// What retention deletes and what it leaves: staged uploads of finished jobs, old logs and
// screenshots, and drafts never sent. The test plays the agent and reads the folders.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { openCoreDatabase } from "../src/core/db.ts";
import { applyingCore, clickSubmit, confirmationOf } from "./core-apply-kit.ts";
import type { TaskKit } from "./core-tasks-kit.ts";
import { NOW } from "./fixture-boards.ts";

// The folder of what Autopilot applied to.
const LANE = "autopilot";
const DAY = 24 * 60;

/** Lets the pipeline work until `done`. */
async function work(kit: TaskKit, what: string, done: () => boolean): Promise<void> {
  const halt = kit.orchestrate();
  for (const end = Date.now() + 20_000; Date.now() < end && !done(); ) await sleep(20);
  await halt();
  assert.ok(done(), what);
}

const places = (kit: TaskKit) => {
  const root = dirname(kit.data);
  const env = kit.env;
  return { staging: env["AUTOPILOT_STAGING"] as string, proof: env["AUTOPILOT_PROOF"] as string, logs: join(root, "logs") };
};

/** A file that is `days` old by the core's clock. */
function aged(path: string, days: number): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "x");
  const then = new Date(Date.parse(NOW) - days * DAY * 60_000);
  utimesSync(path, then, then);
  utimesSync(dirname(path), then, then);
  return path;
}

async function applying(t: TestContext) {
  const kit = await applyingCore(t);
  const root = dirname(kit.data);
  kit.env["AUTOPILOT_LOGS"] = join(root, "logs");
  return kit;
}

test("a finished job's staged uploads go at once; its proof and letter stay", async (t) => {
  const kit = await applying(t);
  const staged = join(places(kit).staging, kit.jobId);
  assert.ok(existsSync(staged));
  const task = (await kit.give("next_task"))["task"];
  await kit.give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(kit.core);
  kit.browser.show(confirmationOf(task.applyUrl));
  await kit.give("record_submission", { task_id: task.id });
  await kit.give("report_task", { task_id: task.id, outcome: "done" });
  await work(kit, "staging gone", () => !existsSync(staged));
  assert.deepEqual(readdirSync(join(places(kit).proof, "core", LANE, kit.jobId)).sort(), ["confirmation.html", "final.png"]);
  assert.equal(readdirSync(join(kit.data, "applications")).length, 1);
});

test("after 15 days old artefacts and unsent drafts go, and nothing outside the folders", async (t) => {
  const kit = await applying(t);
  const at = places(kit);
  await kit.give("skip_job", { job_id: kit.jobId });
  const outside = aged(join(dirname(kit.data), "keep", "notes.txt"), 30);
  const old = aged(join(at.logs, "agent", "old.log"), 16);
  const young = aged(join(at.logs, "young.log"), 3);
  const shot = aged(join(at.proof, "core", LANE, kit.jobId, "step-1.png"), 16);
  const proof = aged(join(at.proof, "core", LANE, kit.jobId, "final.png"), 30);
  symlinkSync(dirname(outside), join(at.logs, "link"));
  const early = await kit.give("run_retention", {}, "dashboard");
  assert.equal(early["counts"]["failed-draft"], 0);
  assert.deepEqual([existsSync(old), existsSync(young), existsSync(shot)], [false, true, false]);
  kit.pass(16 * DAY);
  const late = await kit.give("run_retention", {}, "dashboard");
  assert.equal(late["counts"]["failed-draft"], 1);
  assert.deepEqual(readdirSync(join(kit.data, "applications")), []);
  assert.deepEqual([existsSync(proof), existsSync(outside)], [true, true]);
  const status = await kit.give("get_job", { job_id: kit.jobId });
  assert.equal(status["progress"].state, "skipped");
});

test("retention is the user's command, and it says in the log what it deleted", async (t) => {
  const kit = await applying(t);
  await assert.rejects(kit.give("run_retention"), { message: "run_retention is not yours to give." });
  aged(join(places(kit).logs, "old.log"), 20);
  await kit.give("run_retention", {}, "cli");
  const db = openCoreDatabase(kit.data);
  const event = db.prepare("SELECT who, kind, change FROM core_events WHERE subject_kind = 'artefacts' ORDER BY id DESC").get() as { who: string; kind: string; change: string };
  db.close();
  assert.deepEqual([event.who, event.kind], ["cli", "retention_ran"]);
  assert.match(event.change, /1 agent-log/);
});
