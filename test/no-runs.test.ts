// Otium has no runs any more: what earlier runs left under way goes on in Autopilot where it
// stood, and never twice, and what they did can still be read.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { autopilotKit, HOUR, type AutopilotKit, type Options } from "./autopilot-kit.ts";
import { clickSubmit } from "./core-apply-kit.ts";
import { seedOldRuns, type OldJob } from "./old-runs.ts";

const ON = { on: true, reason: "go" };

/** A posting as a run's sourcing kept it; every one is at an address the mock site answers as open. */
const posting = (company: string) => ({
  id: `old ${company}`,
  source: "greenhouse",
  sourceId: company,
  board: company,
  company,
  title: "Machine Learning Engineer",
  location: "Berlin",
  description: "Python in Berlin",
  postedAt: "2026-11-10T08:00:00.000Z",
  applyUrl: "https://job-boards.greenhouse.io/mockco/jobs/1001",
  contentHash: "x",
  firstSeen: "2026-11-10T08:00:00.000Z",
  lastSeen: "2026-11-10T08:00:00.000Z",
  mergeKey: "",
  canonicalId: null,
  removedAt: null,
});
const old = (company: string, state: OldJob["state"], more: Partial<OldJob> = {}): OldJob => ({ company, state, posting: posting(company), ...more });

const kitWith = (t: TestContext, jobs: OldJob[], options: Options = {}): Promise<AutopilotKit> => autopilotKit(t, { ...options, seed: (data) => seedOldRuns(data, jobs) });
const stateOf = async (kit: AutopilotKit, id: string): Promise<string> => (await kit.give("get_job", { job_id: id })).progress.state;

test("no command starts, stops or shows a run", async (t) => {
  const kit = await autopilotKit(t);
  const names = [...kit.core.commands("cli"), ...kit.core.commands("agent:a")].map((c) => c.name);
  const gone = ["start_run", "stop_run", "resume_run", "close_run", "get_status", "get_board", "list_postings", "set_shares", "preflight"];
  assert.deepEqual(gone.filter((name) => names.includes(name)), []);
  const said = [...kit.core.commands("cli"), ...kit.core.commands("agent:a")].flatMap((c) => (/\b(a|the|this|each|every|open|stopped|next) run\b/i.test(c.description) ? [`${c.name}: ${c.description}`] : []));
  assert.deepEqual(said, []);
});

test("while Autopilot is off, what a run left waits where it stood and no agent gets it", async (t) => {
  const kit = await kitWith(t, [old("Read GmbH", "checked_open"), old("Written GmbH", "staged"), old("Half GmbH", "applying")]);
  await kit.looks();
  assert.equal((await kit.agent("next_task")).task, null);
  // Nothing was sent for it, so the one an agent was applying to when the run stopped is applied to from the start.
  assert.deepEqual(await Promise.all(["job-1", "job-2", "job-3"].map((id) => stateOf(kit, id))), ["checked_open", "staged", "staged"]);
});

test("an application that only waits for an agent is no work while Autopilot is off, so no browser is opened for it", async (t) => {
  const kit = await kitWith(t, [old("Again GmbH", "applying", { waiting: true }), old("Written GmbH", "staged")]);
  await kit.looks();
  assert.equal(await stateOf(kit, "job-1"), "applying");
  assert.equal(kit.core.atWork(), false);
  await kit.give("set_autopilot", ON);
  assert.equal(kit.core.atWork(), true);
});

test("an agent still applying when the update came is never cleared to submit while Autopilot is off", async (t) => {
  const kit = await autopilotKit(t);
  await kit.give("set_autopilot", ON);
  kit.find({ company: "Half GmbH" });
  const task = await kit.task("apply");
  // As the update leaves an agent of a run, dry or live: its task still held, and Autopilot off. No command makes that any more.
  const db = new DatabaseSync(join(kit.data, "otium.db"));
  db.exec("UPDATE autopilot SET is_on = 0, practice = 0, now_since = NULL");
  db.close();
  kit.browser.show(task.applyUrl);
  await assert.rejects(kit.agent("ready_to_submit", { task_id: task.id, submit_ref: "e1" }), /Autopilot is off/);
  assert.throws(() => clickSubmit(kit.core, task.applyUrl));
  assert.deepEqual(await kit.sent(), []);
});

test("with Autopilot on it goes on, best first, and each job is applied to once", async (t) => {
  const kit = await kitWith(t, [old("Read GmbH", "checked_open"), old("Sent GmbH", "applied", { sentAt: "2026-11-10T21:00:00.000Z" }), old("Skipped GmbH", "skipped")]);
  await kit.give("set_autopilot", ON);
  kit.find({ company: "Sent GmbH" }, { company: "Skipped GmbH" }, { company: "New GmbH" });
  assert.deepEqual((await kit.work()).sort(), ["New GmbH", "Read GmbH"]);
  assert.deepEqual((await kit.sent()).sort(), ["New GmbH", "Read GmbH", "Sent GmbH"]);
  const listed = (await kit.state()).jobs.map((j: any) => [j.company, j.search]);
  assert.deepEqual(listed, [["New GmbH", "ai-engineer"], ["Read GmbH", null]]);
});

test("a job whose Submit was clicked in a run is never applied to again", async (t) => {
  const kit = await kitWith(t, [old("Clicked GmbH", "applying", { sentAt: "2026-11-16T07:30:00.000Z" })]);
  await kit.give("set_autopilot", ON);
  await kit.looks();
  assert.equal((await kit.agent("next_task")).task, null);
  assert.equal(await stateOf(kit, "job-1"), "unconfirmed");
});

test("what a run sent in the last 24 hours counts towards the daily number", async (t) => {
  const sentAt = "2026-11-16T07:00:00.000Z";
  const kit = await kitWith(t, [old("One GmbH", "applied", { sentAt }), old("Two GmbH", "applied", { sentAt })], { set: { "pipeline.autopilot.daily": 3 } });
  await kit.give("set_autopilot", ON);
  kit.find({}, {});
  assert.equal((await kit.work()).length, 1);
  assert.match((await kit.state()).waits, /3 of 3 applications/);
});

test("a job two runs had keeps what the newer one knew of it", async (t) => {
  const kit = await kitWith(t, [old("Twice GmbH", "staged", { runs: [1, 2] })]);
  const db = new DatabaseSync(join(kit.data, "otium.db"), { readOnly: true });
  t.after(() => db.close());
  assert.deepEqual(db.prepare("SELECT job, found, search, score, json_extract(posting, '$.fromRun') AS run FROM autopilot_jobs").all().map((r) => ({ ...r })), [{ job: 1, found: null, search: null, score: 62, run: 2 }]);
});

test("the tables only runs used are gone, and what the runs did is still in the event log", async (t) => {
  const kit = await kitWith(t, [old("Read GmbH", "checked_open")]);
  const { events } = await kit.give("list_events", { subject: "run-2" });
  assert.deepEqual(events.map((e: any) => [e.kind, e.reason]), [["run_started", "the evening run"], ["run_stopped", "going to bed"], ["run_closed", "Otium has no runs any more; what was left goes on in Autopilot"]]);
  const db = new DatabaseSync(join(kit.data, "otium.db"), { readOnly: true });
  t.after(() => db.close());
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r["name"]);
  assert.deepEqual(["core_sourcing", "core_sources_read", "core_postings"].filter((name) => tables.includes(name)), []);
});

const PORTAL = { "search.reading.on": true, "search.sources": [], "search.job_boards.sites": ["linkedin", "xing"] };
const card = (id: string, title: string, company: string) => ({ id, title, company, location: "Berlin" });
const read = (id: string, title: string, company: string) => ({ ...card(id, title, company), url: `https://www.linkedin.com/jobs/view/${id}`, description: "Python and machine learning in Berlin.", postedAt: null, companyApplyUrl: null });

test("with Autopilot off no portal is read by itself; Search now hands it to an agent, and what it finds is in the list", async (t) => {
  const kit = await autopilotKit(t, { set: PORTAL });
  kit.signIn("linkedin");
  assert.equal((await kit.agent("next_task")).task, null);

  const asked = await kit.give("search_now", { sources: ["linkedin", "xing"] });
  assert.deepEqual([asked.reading, asked.leftOut.map((l: any) => l.source)], [["linkedin"], ["xing"]]);
  assert.match(asked.leftOut[0].why, /never checked/);

  const { task } = await kit.agent("next_task");
  assert.deepEqual([task.kind, task.site], ["read_portal", "linkedin"]);
  assert.ok(task.searches.length > 0 && task.skills.length > 0);
  assert.equal((await kit.agent("next_task")).task.id, task.id, "asking again returns the task held");
  assert.equal((await kit.give("next_task", {}, "agent:b")).task, null, "one portal is read at a time");

  await kit.agent("open_portal_page", { task_id: task.id, action: "search" });
  const first = await kit.agent("record_portal_postings", { task_id: task.id, postings: [read("1", "AI Engineer", "Fresh GmbH"), { ...read("2", "AI Engineer", "Elsewhere GmbH"), url: "https://example.com/2" }] });
  assert.deepEqual([first.added, first.rejected.map((r: any) => r.entry)], [1, ["linkedin 2"]]);
  const { cards } = await kit.agent("check_portal_listings", { task_id: task.id, cards: [card("1", "AI Engineer", "Fresh GmbH"), card("3", "AI Engineer", "Other GmbH")] });
  assert.deepEqual(cards.map((c: any) => [c.id, c.open]), [["1", false], ["3", true]]);
  await kit.agent("report_portal", { task_id: task.id, outcome: "done" });

  assert.deepEqual((await kit.give("search_jobs", {})).jobs.map((j: any) => j.company), ["Fresh GmbH"]);
  assert.deepEqual((await kit.give("list_ledger")).jobs, [], "nothing is applied to while Autopilot is off");
  assert.equal((await kit.agent("next_task")).task, null, "it was asked for once");
  const sources = (await kit.give("list_sources")).sources;
  assert.equal(sources.find((s: any) => s.key === "linkedin").postings, 1);
});

test("while Autopilot is on a signed-in portal is read twice a day, and one that blocks is left alone for a day", async (t) => {
  const kit = await autopilotKit(t, { set: PORTAL });
  kit.signIn("linkedin", "xing");
  await kit.give("set_autopilot", ON);
  const site = async (): Promise<string | null> => (await kit.agent("next_task")).task?.site ?? null;
  const report = async (more: Record<string, unknown>): Promise<void> => {
    const { task } = await kit.agent("next_task");
    await kit.agent("report_portal", { task_id: task.id, ...more });
  };
  assert.equal(await site(), "linkedin");
  await assert.rejects(report({ outcome: "blocked" }), /needs what blocked it and a reason/);
  await report({ outcome: "blocked", block: "login", reason: "it asked to sign in" });
  assert.equal(await site(), "xing");
  await report({ outcome: "done" });
  assert.equal(await site(), null);

  kit.pass(13 * HOUR);
  kit.signIn("linkedin", "xing");
  assert.equal(await site(), "xing", "twice a day, and the blocked one not at all");
  await report({ outcome: "done" });
  kit.pass(13 * HOUR);
  kit.signIn("linkedin", "xing");
  assert.equal(await site(), "linkedin");
});

test("a portal is not read while an application is in the browser, and a read an agent dropped is handed out again", async (t) => {
  const kit = await autopilotKit(t, { set: PORTAL });
  await kit.give("set_autopilot", ON);
  kit.find({});
  const apply = await kit.task("apply");
  kit.signIn("linkedin");
  assert.equal((await kit.agent("next_task")).task.id, apply.id);
  assert.equal((await kit.give("next_task", {}, "agent:b")).task, null);
  await kit.apply(apply);
  const { task } = await kit.agent("next_task");
  assert.equal(task.site, "linkedin");
  kit.pass(HOUR);
  const again = (await kit.give("next_task", {}, "agent:b")).task;
  assert.deepEqual([again.site, again.id === task.id], ["linkedin", false]);
  await assert.rejects(kit.agent("report_portal", { task_id: task.id, outcome: "done" }), /no longer current/);
});

test("an agent is started when a portal is due and nobody is there to read it", async (t) => {
  const launched: string[] = [];
  const kit = await autopilotKit(t, { set: PORTAL, launchAgent: (harness) => void launched.push(harness) });
  await kit.looks();
  assert.deepEqual(launched, []);
  kit.signIn("linkedin");
  await kit.give("search_now", { sources: ["linkedin"] });
  await kit.looks();
  assert.deepEqual(launched, ["claude"]);
});

test("a portal is not promised to be read when no agent is set to start", async (t) => {
  const kit = await autopilotKit(t, { set: { ...PORTAL, "agent.start": "none" } });
  kit.signIn("linkedin");
  const { reading, leftOut } = await kit.give("search_now", { sources: ["linkedin"] });
  assert.deepEqual(reading, []);
  assert.match(leftOut[0].why, /no agent is set to start/i);
});
