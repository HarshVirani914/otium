// Autopilot: while it is on, the best new jobs of the list are tailored and applied to as they
// appear, within the daily number, the searches' shares and the days set; while it is off,
// nothing is scored, written or sent. Driven through the commands over a clock the test moves.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { CoreNotice, ModelWatch } from "../src/core/core.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { clickSubmit, confirmationOf, setSetting } from "./core-apply-kit.ts";
import { autopilotKit, DAY, HOUR, type AutopilotKit } from "./autopilot-kit.ts";

const ON = { on: true, reason: "go" };
const STUDENT = { title: "Working Student Machine Learning" };

const ledger = async (kit: AutopilotKit): Promise<any[]> => (await kit.give("list_ledger")).jobs;

test("off, nothing is scored, written, applied to or started, whatever Search finds", async (t) => {
  const launched: unknown[] = [];
  const kit = await autopilotKit(t, { launchAgent: (...args) => void launched.push(args) });
  const before = await kit.state();
  assert.deepEqual([before.on, before.practice, before.answered], [false, false, false]);
  kit.find({}, {}, STUDENT);
  await kit.looks();
  assert.deepEqual([await ledger(kit), (await kit.agent("next_task")).task, launched], [[], null, []]);
  assert.deepEqual((await kit.state()).jobs, []);
  assert.deepEqual((await kit.give("model_usage")).jobs, []);
});

test("only the user switches it, and it stays as it was over a restart", async (t) => {
  const kit = await autopilotKit(t);
  await assert.rejects(kit.agent("set_autopilot", ON), /not yours/);
  await assert.rejects(kit.agent("search_and_apply_now"), /not yours/);
  await kit.give("set_autopilot", ON);
  kit.reopen();
  const state = await kit.state();
  assert.deepEqual([state.on, state.practice, state.answered], [true, false, true]);
  await kit.give("set_autopilot", { on: false, reason: "enough" });
  kit.reopen();
  assert.equal((await kit.state()).on, false);
});

test("the question whether to switch it on is answered by a no as well", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", { on: false, reason: "not now" });
  const state = await kit.state();
  assert.deepEqual([state.on, state.answered], [false, true]);
});

test("a job that appears is tailored and applied to by itself, with proof", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({});
  assert.deepEqual(await kit.work(), ["Firm 1"]);
  const [job] = (await kit.state()).jobs;
  assert.deepEqual([job.company, job.search, job.state], ["Firm 1", "ai-engineer", "applied"]);
  assert.ok(job.score > 0.6);
  const record = await kit.give("get_job", { job_id: job.id });
  assert.deepEqual([record.job.status, record.job.channel, record.application.proof.level], ["Submitted", "autopilot", "strong"]);
  assert.equal((await kit.give("get_status")).run, null);
});

test("the best go first, a few at a time, and none below the threshold", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.at_a_time": 2, "pipeline.autopilot.min_score": 0.7 } });
  kit.find({ weak: true, company: "Weak GmbH" }, { postedAt: "2026-10-25T08:00:00.000Z", company: "Older AG" }, { company: "Fresh AG" }, { company: "New AG" });
  await kit.give("set_autopilot", { ...ON });
  await kit.until(async () => (await kit.taken()).length === 2, "two jobs");
  await kit.looks();
  assert.deepEqual((await kit.taken()).sort(), ["Fresh AG", "New AG"]);
  assert.deepEqual((await kit.work()).sort(), ["Fresh AG", "New AG", "Older AG"]);
  assert.ok(!(await ledger(kit)).some((j) => j.company === "Weak GmbH"));
});

test("a job only a show-only search finds is left alone", async (t) => {
  const kit = await autopilotKit(t, { searches: { "working-student": { mode: "show" } } });
  await kit.give("set_autopilot", ON);
  kit.find(STUDENT);
  await kit.looks();
  assert.deepEqual(await ledger(kit), []);
});

test("a hidden job and a role the ledger already has are left alone", async (t) => {
  const kit = await autopilotKit(t);
  kit.find({ company: "Known AG" }, { company: "Hidden AG" });
  await kit.give("add_application", { company: "Known AG", role: "Machine Learning Engineer", url: "https://example.com/1", status: "Applied" });
  const hidden = (await kit.give("search_jobs")).jobs.find((j: any) => j.company === "Hidden AG");
  await kit.give("hide_found_job", { id: hidden.id, hidden: true });
  await kit.give("set_autopilot", ON);
  await kit.looks();
  assert.deepEqual([(await kit.state()).jobs, (await ledger(kit)).length], [[], 1]);
});

test("the daily number holds for any 24 hours", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.daily": 2 } });
  await kit.give("set_autopilot", ON);
  kit.find({}, {}, {}, {});
  assert.equal((await kit.work()).length, 2);
  const state = await kit.state();
  assert.deepEqual([state.daily.limit, state.daily.used], [2, 2]);
  assert.match(state.waits, /2 of 2/);
  kit.pass(23 * HOUR);
  kit.find({}, {});
  assert.deepEqual(await kit.work(), [], "a new day has begun, but 24 hours have not passed");
  kit.pass(2 * HOUR);
  kit.find({}, {}, {});
  assert.equal((await kit.work()).length, 2);
  assert.equal((await kit.sent()).length, 4);
});

test("an application the user asked for by hand does not count towards it", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.daily": 1 } });
  await kit.give("set_autopilot", ON);
  const cv = (await import("./fake-pdf.ts")).fakePdf("cv");
  const { id } = await kit.give("apply_to_job", { posting: { url: "https://job-boards.greenhouse.io/mockco/jobs/1001", company: "MockCo", title: "Data Engineer" }, documents: { cv: { content: Buffer.from(cv, "latin1").toString("base64") } } });
  kit.find({});
  assert.deepEqual((await kit.work()).sort(), ["Firm 1", "MockCo"]);
  assert.deepEqual([(await kit.state()).daily.used, (await kit.state()).jobs.some((j: any) => j.id === id)], [1, false]);
});

test("each search keeps its share until the evening, then the others get what is left", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.daily": 4 }, searches: { "ai-engineer": { dailyShare: 2 }, "working-student": { dailyShare: 2 } } });
  await kit.give("set_autopilot", ON);
  kit.find({}, {}, {}, {}, {});
  assert.equal((await kit.work()).length, 2, "the student share is kept for student jobs");
  assert.deepEqual((await kit.state()).shares.map((s: any) => [s.search, s.share, s.used]), [["ai-engineer", 2, 2], ["working-student", 2, 0]]);
  kit.find({ ...STUDENT, company: "Uni AG" });
  assert.deepEqual(await kit.work(), ["Uni AG"]);
  kit.pass(9 * HOUR + 1);
  kit.find({}, {});
  assert.equal((await kit.work()).length, 1, "18:00 has passed, and one place is left");
});

test("a search without a share takes what the shares leave", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.daily": 3 }, searches: { "working-student": { dailyShare: 2 } } });
  await kit.give("set_autopilot", ON);
  kit.find({}, {}, {});
  assert.equal((await kit.work()).length, 1);
});

test("nothing is applied to on a day that is off, and the list still fills", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.pass(5 * DAY);
  kit.find({});
  await kit.looks();
  const state = await kit.state();
  assert.deepEqual([state.jobs, (await kit.give("search_jobs")).total], [[], 1]);
  assert.match(state.waits, /Saturday/);
  kit.pass(2 * DAY);
  kit.find({ id: "p1", company: "Firm 1" });
  assert.equal((await kit.work()).length, 1);
});

test("while the model is away jobs wait with the reason, then go on, each once", async (t) => {
  let state: ReturnType<ModelWatch["state"]> = "up";
  const told: CoreNotice[] = [];
  const model: ModelWatch = { state: () => state, error: () => (state === "down" ? "connection refused" : null), check: async () => undefined };
  const kit = await autopilotKit(t, { model, notify: (n) => void told.push(n) });
  await kit.give("set_autopilot", ON);
  kit.find({}, {});
  const held = await kit.task("tailor");
  state = "down";
  await kit.until(async () => /connection refused/.test((await kit.state()).waits ?? ""), "the reason");
  assert.equal((await kit.agent("next_task")).task, null);
  kit.pass(5 * HOUR);
  kit.find({});
  await kit.looks();
  assert.equal((await kit.state()).jobs.length, 2, "nothing new is taken");
  assert.equal((await kit.give("search_jobs")).total, 3, "Search goes on");
  assert.deepEqual(told.map((n) => n.kind), ["autopilot_paused"]);
  state = "up";
  const again = await kit.task();
  assert.equal(again.id, held.id, "the task in hand is still the agent's");
  assert.deepEqual((await kit.work()).sort(), ["Firm 1", "Firm 2", "Firm 3"]);
  assert.equal((await kit.sent()).length, 3);
});

test("without an approved base CV no job is taken, and the reason is shown", async (t) => {
  const kit = await autopilotKit(t, { base: false });
  await kit.give("set_autopilot", ON);
  kit.find({});
  await kit.looks();
  const state = await kit.state();
  assert.deepEqual(state.jobs, []);
  assert.match(state.waits, /No base CV is approved/);
});

test("a job with a company page and a portal's link is applied to on the company page", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  const role = { company: "Both AG", location: "Berlin" };
  kit.find({ ...role, id: "li1", source: "linkedin", board: "linkedin", applyUrl: "https://www.linkedin.com/jobs/view/1" }, { ...role, id: "gh1", applyUrl: "https://job-boards.greenhouse.io/both/jobs/1" });
  await kit.tailor(await kit.task("tailor"));
  const task = await kit.task("apply");
  assert.deepEqual([task.system, new URL(task.applyUrl).pathname.endsWith("/both/jobs/1")], ["greenhouse", true]);
});

test("a job only a portal lists is followed to where it is applied to first", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({ source: "linkedin", board: "linkedin", applyUrl: "https://www.linkedin.com/jobs/view/1" });
  assert.equal((await kit.task()).kind, "route");
});

test("practice mode does everything up to Submit and never sends; switched to real, each job is sent once", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", { ...ON, practice: true });
  kit.find({}, {});
  assert.deepEqual((await kit.work()).sort(), ["Firm 1", "Firm 2"]);
  assert.deepEqual(await kit.sent(), []);
  assert.deepEqual((await kit.state()).jobs.map((j: any) => [j.state, j.rehearsed]), [["staged", true], ["staged", true]]);
  assert.deepEqual(await kit.work(), [], "a rehearsed job is not rehearsed again");
  await kit.give("set_autopilot", { practice: false, reason: "for real" });
  assert.deepEqual((await kit.work()).sort(), ["Firm 1", "Firm 2"]);
  assert.equal((await kit.sent()).length, 2);
});

test("practice counts towards the daily number, so that it cannot rehearse the whole list", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.daily": 1 } });
  await kit.give("set_autopilot", { ...ON, practice: true });
  kit.find({}, {}, {});
  assert.equal((await kit.work()).length, 1);
});

test("switched off before Submit, the application is taken back and nothing is sent; on again, it is sent once", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({}, {});
  await kit.tailor(await kit.task("tailor"));
  const task = await kit.task("apply");
  kit.browser.show(task.applyUrl);
  assert.equal((await kit.agent("ready_to_submit", { task_id: task.id, submit_ref: "e1" })).submit, true);
  await kit.give("set_autopilot", { on: false, reason: "stop" });
  assert.throws(() => clickSubmit(kit.core, task.applyUrl), "the cleared click is refused");
  await assert.rejects(kit.agent("count_step", { task_id: task.id, url: task.applyUrl }), /no longer current/);
  assert.deepEqual([await kit.work(), await kit.sent()], [[], []]);
  await kit.give("set_autopilot", ON);
  assert.deepEqual((await kit.work()).sort(), ["Firm 1", "Firm 2"]);
  assert.equal((await kit.sent()).length, 2);
});

test("switched off after Submit, the application finishes its proof and nothing new starts", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({}, {});
  await kit.tailor(await kit.task("tailor"));
  const task = await kit.task("apply");
  kit.browser.show(task.applyUrl);
  await kit.agent("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(kit.core, task.applyUrl);
  await kit.give("set_autopilot", { on: false, reason: "stop" });
  kit.browser.show(confirmationOf(task.applyUrl));
  await kit.agent("record_submission", { task_id: task.id });
  assert.equal((await kit.agent("report_task", { task_id: task.id, outcome: "done" })).progress.state, "applied");
  assert.deepEqual([await kit.work(), (await kit.sent()).length], [[], 1]);
});

test("search and apply now works without the switch, on any day, until nothing is left", async (t) => {
  const kit = await autopilotKit(t);
  kit.pass(5 * DAY);
  kit.find({}, {});
  const { now } = await kit.give("search_and_apply_now", { reason: "now" });
  assert.equal(now, true);
  assert.deepEqual((await kit.work()).sort(), ["Firm 1", "Firm 2"]);
  const state = await kit.state();
  assert.deepEqual([state.on, state.now], [false, false], "it ended by itself");
  kit.find({});
  assert.deepEqual(await kit.work(), []);
});

test("search and apply now stops at the daily number and lets one search use what another leaves", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.daily": 3 }, searches: { "ai-engineer": { dailyShare: 1 }, "working-student": { dailyShare: 2 } } });
  kit.find({}, {}, {}, {});
  await kit.give("search_and_apply_now", { reason: "now" });
  assert.equal((await kit.work()).length, 3);
  assert.equal((await kit.state()).now, false);
});

test("a restart in the middle applies to each job once", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({}, {});
  await kit.tailor(await kit.task("tailor"));
  const task = await kit.task("apply");
  kit.browser.show(task.applyUrl);
  await kit.agent("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  clickSubmit(kit.core, task.applyUrl);
  kit.reopen();
  kit.pass(31);
  const rest = await kit.work();
  assert.equal(rest.length, 1);
  assert.ok(!rest.includes(task.company), "a clicked Submit is never clicked again");
  assert.deepEqual((await kit.state()).jobs.map((j: any) => j.state).sort(), ["applied", "unconfirmed"]);
});

test("a job Autopilot works on is not applied to a second time by hand or by a run", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({});
  const task = await kit.task("tailor");
  const cv = (await import("./fake-pdf.ts")).fakePdf("cv");
  const posting = { url: task.url, company: task.company, title: task.title };
  await assert.rejects(kit.give("apply_to_job", { posting, documents: { cv: { content: Buffer.from(cv, "latin1").toString("base64") } } }), /already/);
});

test("while a run is open Autopilot waits and says so", async (t) => {
  const kit = await autopilotKit(t);
  const db = openCoreDatabase(kit.data);
  // A run is only ever started by a command that reads live sources, so its row is written here.
  db.prepare("INSERT INTO core_runs (status, dry_run, left_out, started_at, updated_at) VALUES ('running', 0, '[]', ?, ?)").run("2026-11-16T07:00:00.000Z", "2026-11-16T07:00:00.000Z");
  db.prepare("INSERT INTO core_sourcing (run, state, sources, started_at) VALUES (1, 'done', 0, '2026-11-16T07:00:00.000Z')").run();
  db.close();
  await kit.give("set_autopilot", ON);
  kit.find({});
  await kit.looks();
  const state = await kit.state();
  assert.deepEqual(state.jobs, []);
  assert.match(state.waits, /run-1/);
});

test("an agent is started when Autopilot has work and nobody is there to take it", async (t) => {
  const launched: unknown[] = [];
  const kit = await autopilotKit(t, { launchAgent: (harness, mode) => void launched.push([harness, mode]) });
  await kit.give("set_autopilot", ON);
  kit.find({});
  await kit.looks();
  kit.pass(4);
  await kit.until(async () => launched.length > 0, "an agent");
  await kit.looks();
  assert.deepEqual(launched, [["claude", "tasks"]]);
  assert.equal(kit.core.atWork(), true);
  await kit.give("set_autopilot", { on: false, reason: "stop" });
  kit.pass(HOUR);
  await kit.looks();
  assert.deepEqual([launched.length, kit.core.atWork(), kit.core.staysUp()], [1, false, false]);
});

test("a job that needs the user waits for them, and goes on when it is handed back", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({});
  await kit.tailor(await kit.task("tailor"));
  const task = await kit.task("apply");
  await kit.agent("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA" });
  assert.deepEqual((await kit.give("list_needs_you")).jobs.map((j: any) => j.job.id), [task.jobId]);
  await kit.give("hand_back_job", { job_id: task.jobId, reason: "solved" });
  assert.deepEqual(await kit.work(), [task.company]);
});

test("search and apply now is refused while a run is open or something needed is missing", async (t) => {
  const without = await autopilotKit(t, { base: false });
  await assert.rejects(without.give("search_and_apply_now"), /No base CV is approved/);
  assert.equal((await without.state()).now, false);
  const kit = await autopilotKit(t);
  kit.inDb((db) => db.prepare("INSERT INTO core_runs (status, dry_run, left_out, started_at, updated_at) VALUES ('running', 0, '[]', ?, ?)").run("2026-11-16T07:00:00.000Z", "2026-11-16T07:00:00.000Z"));
  await assert.rejects(kit.give("search_and_apply_now"), /run-1 is open/);
});

test("no job is taken while the judge cannot be reached, and it goes on by itself once it can", async (t) => {
  // Every letter is judged before it is sent, so a job taken without the judge would only end with the user.
  const kit = await autopilotKit(t, { set: { "models.judge": "local", "models.local_model": "any", "models.local_api": "http://127.0.0.1:9/v1" } });
  await kit.give("set_autopilot", ON);
  kit.find({});
  await kit.until(async () => /judge model/.test((await kit.state()).waits ?? ""), "the reason");
  assert.deepEqual((await kit.state()).jobs, []);
  const { createServer } = await import("node:http");
  const server = createServer((_req, res) => res.end("{}")).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((done) => server.once("listening", done));
  setSetting(kit.data, "models.local_api", `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`);
  kit.pass(6);
  await kit.until(async () => (await kit.taken()).length === 1, "the job");
  assert.equal((await kit.state()).waits, null);
});

test("jobs that wait for a board's cap leave room for the others", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.at_a_time": 1, "pipeline.caps.linkedin.applications": 0 } });
  await kit.give("set_autopilot", ON);
  kit.find({ company: "Easy AG" });
  const task = await kit.task("tailor");
  await kit.tailor(task);
  // Only an agent that follows a posting finds it applies on the board, so its route is written here.
  kit.inDb((db) => db.prepare("INSERT INTO core_routes (job, site, pages, url, system) VALUES (?, 'linkedin', 1, 'https://www.linkedin.com/jobs/view/1', 'linkedin_easy_apply')").run(Number(task.jobId.slice(4))));
  await kit.looks();
  kit.find({ company: "Next AG" });
  await kit.until(async () => (await kit.taken()).includes("Next AG"), "the next job");
});

test("an agent works Autopilot's jobs after a run was stopped, and the browser is open to it", async (t) => {
  const kit = await autopilotKit(t);
  kit.inDb((db) => db.prepare("INSERT INTO core_runs (status, dry_run, left_out, started_at, updated_at) VALUES ('stopped', 0, '[]', ?, ?)").run("2026-11-16T07:00:00.000Z", "2026-11-16T07:00:00.000Z"));
  await kit.give("set_autopilot", ON);
  kit.find({});
  await kit.task("tailor");
  assert.equal(kit.core.heldOutsideRuns(), true);
});

test("switching without saying what, and settings that name no day, are refused", async (t) => {
  const kit = await autopilotKit(t);
  await assert.rejects(kit.give("set_autopilot", { reason: "?" }), /on or practice/);
  const { Settings } = await import("../src/settings/store.ts");
  const settings = Settings.open(kit.data);
  t.after(() => settings.close());
  assert.throws(() => settings.set("pipeline.autopilot.days", ["mon", "someday"], "test"), /someday/);
});

test("every switch, wait and round is in the event log with who did it", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", { ...ON, practice: true });
  await kit.give("set_autopilot", { practice: false, reason: "for real" });
  await kit.give("set_autopilot", { on: false, reason: "stop" });
  const events = kit.inDb((db) => db.prepare("SELECT who, reason, change FROM core_events WHERE subject_kind = 'autopilot' ORDER BY id").all()) as { who: string; reason: string; change: string }[];
  assert.deepEqual(events.map((e) => [e.who, e.reason, JSON.parse(e.change)]), [
    ["cli", "go", { from: "off", to: "practice" }],
    ["cli", "for real", { from: "practice", to: "on" }],
    ["cli", "stop", { from: "on", to: "off" }],
  ]);
});
