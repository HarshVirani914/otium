// Scoring on the core: a dealbreaker rejects a found job, every other job gets a match
// percentage, and at the gate a match below the ask band beyond the tolerated gaps or a fit
// check that would skip ends the job while a weaker match goes on. The test gives commands and
// reads what they show.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";

import { parse } from "yaml";

import { parseSearch } from "../src/discovery/search.ts";
import { FAKE_CV, readyToStage, setSetting } from "./core-apply-kit.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";
import { SEARCH } from "./fixture-boards.ts";

/** What each job of the board of dealbreaker cases lacks for each saved search; one with a null is one Autopilot may take. */
async function fitsWith(t: TestContext, search: Record<string, unknown>): Promise<Map<string, (string | null)[]>> {
  const { give } = await tailoringCore(t, { batch: 1, board: "dealbreakers", search });
  const { jobs } = await give("search_jobs", {}, "cli");
  const fits = await Promise.all(jobs.map(async (j: any) => [j.title, (await give("get_found_job", { id: j.id }, "cli"))["fits"].map((f: any) => f.reason)] as const));
  return new Map(fits);
}

test("only a dealbreaker rejects a job: an early start date or long hours do not, German above the level and a foreign place do", async (t) => {
  const fits = await fitsWith(t, {});
  assert.ok(fits.get("Machine Learning Engineer")?.includes(null), JSON.stringify([...fits]));
  assert.ok(fits.get("Python Engineer")?.includes(null));
  const lacks = (title: string, why: RegExp) => {
    const reasons = fits.get(title) ?? [null];
    assert.ok(!reasons.includes(null) && reasons.some((r) => why.test(r ?? "")), JSON.stringify(reasons));
  };
  lacks("Software Engineer", /^german: requires C1/);
  lacks("Data Science Engineer", /^location: /);
});

test("a dealbreaker switched off no longer rejects, and hours reject once the user names a most", async (t) => {
  const fits = await fitsWith(t, { dealbreakers: { german: false, work_permit: false, max_hours: 20 } });
  assert.ok(fits.get("Software Engineer")?.includes(null), JSON.stringify([...fits]));
  assert.ok(fits.get("Python Engineer")?.includes("hours: asks for at least 32 hours a week, above your 20"));
});

const ENV = { AUTOPILOT_CV_SCRIPT: FAKE_CV };

interface Fit {
  musts: string[];
  verdict?: "apply" | "skip";
  dealbreaker?: string;
  settings?: Record<string, unknown>;
}

/** One job taken to its fit record; `finish` builds unless told not to, reports done and returns the job's record in the state wanted. */
async function judged(t: TestContext, fit: Fit) {
  const kit = await tailoringCore(t, { batch: 1, env: ENV });
  await readyToStage(kit.data);
  for (const [key, value] of Object.entries(fit.settings ?? {})) setSetting(kit.data, key, value);
  const task = (await kit.give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: fit.musts } });
  await on("run_cv", { command: "fit" });
  const record = () => on("record_fit", { judgements: [], verdict: fit.verdict ?? "apply", reason: "as read", ...(fit.dealbreaker ? { dealbreaker: fit.dealbreaker } : {}) });
  const finish = async (state: string, build = true) => {
    if (build) await on("build_application");
    await on("report_task", { outcome: "done" });
    return kit.settle(task.jobId, state);
  };
  return { ...kit, task, on, record, finish };
}

const gateOf = (record: Record<string, any>): Record<string, any> => record["stages"].findLast((s: any) => s.stage === "gated").produced;
const KUBERNETES = ["Kubernetes in production", "Helm charts", "Terraform"];

test("a job in the apply band goes on without asking, and its record shows the breakdown", async (t) => {
  const job = await judged(t, { musts: ["Python experience"] });
  await job.record();
  const { passed, reasons, match } = gateOf(await job.finish("staged"));
  assert.deepEqual([passed, reasons], [true, []]);
  assert.ok(match.percent >= 80, JSON.stringify(match));
  assert.deepEqual([match.band, match.mustHaves.percent, match.mustHaves.have, match.mustHaves.missing, match.withinTolerance], ["apply", 100, ["Python experience"], [], true]);
  assert.ok(match.mustHaves.weight > match.roleType.weight && match.mustHaves.weight > match.angle.weight);
});

test("a job in the ask band goes on without asking, its record showing the band and what is missing", async (t) => {
  const job = await judged(t, { musts: ["Python experience", "Kubernetes in production"] });
  await job.record();
  const { passed, match } = gateOf(await job.finish("staged"));
  assert.deepEqual([passed, match.band, match.mustHaves.missing], [true, "ask", ["Kubernetes in production"]]);
});

test("the bands and the gap tolerance are the user's settings", async (t) => {
  const musts = ["Python experience", "Python testing", "Python typing", "Python tooling", "Kubernetes in production"];
  const strict = await judged(t, { musts, settings: { "search.match.apply_from": 100, "search.match.ask_from": 99, "search.match.gap_tolerance": 0 } });
  await strict.record();
  assert.match((await strict.finish("skipped"))["progress"].why, /below the ask band \(99\); 1 must-have missing, more than the 0 you tolerate/);
  const lenient = await judged(t, { musts, settings: { "search.match.apply_from": 100, "search.match.ask_from": 99, "search.match.gap_tolerance": 1 } });
  await lenient.record();
  assert.equal(gateOf(await lenient.finish("staged")).passed, true);
});

test("below the ask band a job missing more than tolerated is skipped; within the tolerance it goes on", async (t) => {
  const far = await judged(t, { musts: KUBERNETES });
  await far.record();
  const skipped = await far.finish("skipped");
  assert.match(skipped["progress"].why, /^match \d+% is below the ask band \(60\); 3 must-haves missing, more than the 2 you tolerate/);
  const near = await judged(t, { musts: KUBERNETES, settings: { "search.match.gap_tolerance": 3 } });
  await near.record();
  assert.equal(gateOf(await near.finish("staged")).match.band, "ask");
});

test("a fit check that skips by naming a dealbreaker ends the job without a build", async (t) => {
  const job = await judged(t, { musts: ["Python experience"], verdict: "skip", dealbreaker: "german" });
  await job.record();
  const skipped = await job.finish("skipped", false);
  assert.equal(skipped["progress"].why, "dealbreaker German level: as read");
});

test("a fit check that skips without naming a dealbreaker ends the job at the gate", async (t) => {
  const job = await judged(t, { musts: KUBERNETES, verdict: "skip" });
  await job.record();
  const skipped = await job.finish("skipped");
  assert.equal(skipped["progress"].why, "the fit check would skip it: as read");
});

test("a dealbreaker can only be named with a skip, and only one the user has set", async (t) => {
  const hours = await judged(t, { musts: ["Python experience"], verdict: "skip", dealbreaker: "hours" });
  await assert.rejects(hours.record(), { message: "weekly hours is not one of the user's dealbreakers. Skip without naming one: the gate then ends the job." });
  await assert.rejects(hours.on("record_fit", { verdict: "apply", reason: "fits", dealbreaker: "german" }), { message: "Only a skip names a dealbreaker." });
});

test("bands that cross are refused as settings", () => {
  const doc = parse(readFileSync(SEARCH, "utf8")) as Record<string, unknown>;
  assert.throws(() => parseSearch({ ...doc, match: { apply_from: 50, ask_from: 70 } }, "test"), /ask_from: must not be above apply_from/);
});
