// At run time the pipeline reads and writes only otium.db. A run is taken as far as a staged and
// dry-run application with every file access in the user data directory noted; only what an
// application is made of on disk, and what a later change still has to move, may show.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { openCoreDatabase } from "../src/core/db.ts";
import { FAKE_CV, fakeBrowser, readyToStage, tailorNext } from "./core-apply-kit.ts";
import { tailoringCore } from "./core-tasks-kit.ts";
import { watch } from "./storage-guard.mjs";

/** What may be touched for good: each job's own application folder. */
const ALWAYS = [/^applications(\/|$)/];

/** Paths still read from files, each with the change that removes it. */
const UNTIL: [RegExp, string][] = [
  [/^library(\/|$)/, "#358: the sentence library"],
  [/^stories(\/|$)/, "#358: story cards"],
  [/^config(\/|$)/, "#358: selection and synonyms"],
  [/^cv(\/|$)/, "#358: the CV builder's base content"],
  [/^\.cv-view(\/|$)/, "#358: the CV builder's copy of the profile and story cards"],
];

test("a run up to a dry-run application touches no file of the user data directory but the job's own", async (t) => {
  const kit = await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV }, browser: fakeBrowser() });
  await readyToStage(kit.data);
  const seen = watch(kit.data);
  const jobId = await tailorNext(kit.give);
  await kit.settle(jobId, "staged");
  const db = openCoreDatabase(kit.data);
  db.exec("UPDATE core_runs SET dry_run = 1");
  db.close();
  const task = (await kit.give("next_task"))["task"];
  await kit.give("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  await kit.give("report_task", { task_id: task.id, outcome: "done" });

  const touched = [...seen];
  assert.ok(touched.some((line) => / applications\//.test(line)), "the guard saw nothing, so it guards nothing");
  const stray = touched.filter((line) => {
    const path = line.slice(line.indexOf(" ") + 1);
    return ![...ALWAYS, ...UNTIL.map(([pattern]) => pattern)].some((pattern) => pattern.test(path));
  });
  assert.deepEqual(stray.sort(), []);
});

test("no config loader takes the path of a file: they read the settings store", () => {
  const source = readFileSync(new URL("../src/settings/source.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /readFileSync|ConfigSource/);
});
