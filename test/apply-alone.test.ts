// Apply on its own: an address and documents in, an application with its proof out, over a database
// with no run, no base CV and no saved search. Driven through the commands as an agent and the user
// give them; the form is the mock application site, sent the files the task handed out.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { openCore, type Core, type CoreOptions } from "../src/core/core.ts";
import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { startMockSite } from "../src/mock-site/server.ts";
import { takeFound, type FoundPosting } from "../src/search/job-list.ts";
import { keptProfile, saveProfile } from "../src/profile/store.ts";
import { baseWriter, seedApprovedBase } from "./approved-base.ts";
import { clickSubmit, FAKE_CV, fakeBrowser, setSetting } from "./core-apply-kit.ts";
import { makeReady } from "./core-kit.ts";
import { tailoringCore } from "./core-tasks-kit.ts";
import { fakePdf } from "./fake-pdf.ts";
import { NOW } from "./fixture-boards.ts";
import { Browser } from "./mock-browser.ts";

const pdf = (text: string): string => Buffer.from(fakePdf(text), "latin1").toString("base64");
const CV = { content: pdf("my own CV") };
const LETTER = { content: pdf("my own letter") };
const at = (job: string, title = "Machine Learning Engineer") => ({ url: `https://job-boards.greenhouse.io/mockco/jobs/${job}`, company: "MockCo", title });
const FIRST = at("1001");
const SECOND = at("1003", "Junior AI Engineer");
const CLOSED = at("1002", "AI Research Intern");

/** The answer every form asks for, so that the bank is not empty. */
const NOTICE = { question: "What is your notice period?", answer: "none" };

async function alone(t: TestContext, options: { agent?: string; answers?: boolean; /** Keeps the example's saved searches. */ searches?: boolean; launchAgent?: CoreOptions["launchAgent"] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "otium-apply-"));
  const data = join(dir, "data");
  makeReady(data, false);
  const db = openCoreDatabase(data);
  if (!options.searches) transaction(db, () => {
    const { profile, version } = keptProfile(db)!;
    saveProfile({ db, who: "cli", reason: "no searches", at: NOW }, { ...profile, searches: [] }, version);
  });
  db.close();
  setSetting(data, "agent.start", options.agent ?? "claude");
  const site = await startMockSite({ now: () => new Date(NOW) });
  const browser = fakeBrowser();
  const env: Record<string, string> = {
    AUTOPILOT_DATA: data,
    AUTOPILOT_GREENHOUSE_BOARDS: `${site.url}/greenhouse`,
    AUTOPILOT_STAGING: join(dir, "staging"),
    AUTOPILOT_PROOF: join(dir, "proof"),
  };
  let clock = Date.parse(NOW);
  const open = (): Core => openCore(data, () => new Date(clock), { env, stateDb: join(dir, "state.db"), browser, launchAgent: options.launchAgent });
  let core = open();
  t.after(async () => {
    core.close();
    await site.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const give = (name: string, input: Record<string, unknown> = {}): Promise<any> => core.give(name, input, "cli");
  if (options.answers !== false) await give("save_answer", NOTICE);
  return {
    dir,
    data,
    env,
    site,
    get core() {
      return core;
    },
    orchestrate: () => core.orchestrate(20),
    browser,
    give,
    agent: (name: string, input: Record<string, unknown> = {}): Promise<any> => core.give(name, input, "agent:a"),
    click: (url: string) => clickSubmit(core, url),
    pass: (minutes: number) => void (clock += minutes * 60_000),
    /** Lets the pipeline work until the job stands there. */
    async settle(id: string, state: string): Promise<any> {
      const halt = core.orchestrate(20);
      try {
        let record = await give("get_job", { job_id: id });
        for (const end = Date.now() + 20_000; Date.now() < end && record.progress.state !== state; record = await give("get_job", { job_id: id })) await sleep(20);
        assert.equal(record.progress.state, state, JSON.stringify(record.progress));
        return record;
      } finally {
        await halt();
      }
    },
    reopen() {
      core.close();
      core = open();
    },
  };
}
type Alone = Awaited<ReturnType<typeof alone>>;

/** Fills in and sends the mock form of a task as an agent would, with the files it was handed. */
async function send(kit: Alone, task: any): Promise<void> {
  const on = (command: string, input: Record<string, unknown> = {}) => kit.agent(command, { task_id: task.id, ...input });
  await on("count_step", { url: task.applyUrl });
  const form = new FormData();
  for (const [name, value] of Object.entries({ first_name: "Test", last_name: "Applicant", email: "jobs@autopilot.test", phone: "+49 9281 000000", question_work_authorization: "Yes", question_notice_period: "now" })) form.set(name, value);
  for (const d of task.documents.documents) if (d.id === "cv" || d.id === "cover-letter") form.set(d.id === "cv" ? "resume" : "cover_letter", new File([readFileSync(d.path)], basename(d.path), { type: "application/pdf" }));
  assert.equal((await on("ready_to_submit", { submit_ref: "e1" })).submit, true);
  kit.click(task.applyUrl);
  const browser = new Browser(kit.site.url);
  const sent = await browser.post(new URL(task.applyUrl).pathname, form);
  assert.equal(sent.status, 303, sent.body);
  const page = await browser.get(sent.location!);
  kit.browser.show(new URL(sent.location!, kit.site.url).href, page.body);
  await on("record_submission");
}

const submissions = async (kit: Alone): Promise<any[]> => ((await (await fetch(`${kit.site.url}/__mock/submissions`)).json()) as { submissions: any[] }).submissions;

test("an uploaded CV is sent with proof, with no run, no base CV and no saved search", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV, letter: LETTER } });
  await kit.settle(id, "staged");
  const { task } = await kit.agent("next_task");
  assert.deepEqual([task.kind, task.jobId, task.company, task.title, task.system, task.dryRun], ["apply", id, "MockCo", FIRST.title, "greenhouse", false]);
  await send(kit, task);
  const record = await kit.agent("report_task", { task_id: task.id, outcome: "done" });
  assert.deepEqual([record.progress.state, record.job.status, record.job.channel, record.application.proof.level], ["applied", "Submitted", "autopilot", "strong"]);
  const [sent, ...others] = await submissions(kit);
  assert.equal(others.length, 0);
  assert.deepEqual(sent.files.map((f: any) => f.field), ["resume", "cover_letter"]);
  assert.equal(readFileSync(join(kit.data, record.job.folder, "cv.pdf")).toString("base64"), CV.content);
  assert.equal((await kit.give("get_status")).run, null);
});

test("a CV alone is enough: no letter is staged and none is missed", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } });
  await kit.settle(id, "staged");
  const { task } = await kit.agent("next_task");
  assert.equal(task.documents.letter, null);
  assert.deepEqual(task.documents.documents.map((d: any) => d.id), ["cv"]);
});

test("a role already in the ledger is refused, and says where it stands", async (t) => {
  const kit = await alone(t);
  await kit.give("add_application", { company: FIRST.company, role: FIRST.title, url: FIRST.url, status: "Applied" });
  await assert.rejects(kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } }), /already.*Applied/s);
  assert.deepEqual((await kit.give("list_asked_applications")).applications, []);
});

test("two requests for one job make one application, also after a restart between them", async (t) => {
  const kit = await alone(t);
  const ask = () => kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } });
  const [one, two] = await Promise.all([ask(), ask()]);
  assert.deepEqual([one.id === two.id, one.already, two.already], [true, false, true]);
  kit.reopen();
  assert.deepEqual([(await ask()).id, (await ask()).already], [one.id, true]);
  await kit.settle(one.id, "staged");
  const { task } = await kit.agent("next_task");
  await send(kit, task);
  await kit.agent("report_task", { task_id: task.id, outcome: "done" });
  kit.reopen();
  await assert.rejects(ask(), /already/);
  assert.equal((await submissions(kit)).length, 1);
  assert.equal((await kit.give("list_ledger")).jobs.length, 1);
});

test("a Submit that was clicked is never clicked again after a restart", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } });
  await kit.settle(id, "staged");
  const { task } = await kit.agent("next_task");
  await kit.agent("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  kit.click(task.applyUrl);
  kit.reopen();
  kit.pass(31);
  await kit.settle(id, "unconfirmed");
  assert.equal((await kit.agent("next_task")).task, null);
  await assert.rejects(kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } }), /already/);
});

test("hand-started applications wait in the order they were asked for", async (t) => {
  const kit = await alone(t);
  const second = await kit.give("apply_to_job", { posting: SECOND, documents: { cv: CV } });
  const first = await kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } });
  await kit.settle(second.id, "staged");
  await kit.settle(first.id, "staged");
  assert.deepEqual((await kit.give("list_asked_applications")).applications.map((a: any) => a.id), [second.id, first.id]);
  const { task } = await kit.agent("next_task");
  assert.equal(task.jobId, second.id);
  assert.equal((await kit.give("list_asked_applications")).applications[0].state, "applying");
  // The browser takes one application at a time.
  assert.equal((await kit.agent("next_task", { worker: "b" })).task, null, "one application at a time");
  await kit.agent("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA" });
  assert.equal((await kit.agent("next_task")).task.jobId, first.id);
});

test("one asked for while a run works goes first and leaves the run's number as it is", async (t) => {
  const kit = await tailoringCore(t, { batch: 2 });
  setSetting(kit.data, "agent.start", "claude");
  await kit.give("save_answer", NOTICE, "cli");
  const selected = async (): Promise<number> => (await kit.give("get_status"))["sourcing"].selected;
  assert.equal(await selected(), 2);
  const { id } = await kit.give("apply_to_job", { posting: { url: "https://jobs.example.com/77", company: "Elsewhere GmbH", title: "Data Engineer" }, documents: { cv: CV } }, "cli");
  assert.equal(await selected(), 2);
  const record = await kit.give("get_job", { job_id: id });
  assert.ok(record["events"].length > 0);
  // The run ends, and what was asked for by hand goes on.
  await kit.give("stop_run", { reason: "enough" });
  assert.equal((await kit.give("get_job", { job_id: id }))["progress"].why, null);
});

test("a job a run already works on is not applied to a second time by hand", async (t) => {
  const kit = await tailoringCore(t, { batch: 1 });
  setSetting(kit.data, "agent.start", "claude");
  await kit.give("save_answer", NOTICE, "cli");
  const [job] = (await kit.give("list_ledger"))["jobs"];
  await assert.rejects(kit.give("apply_to_job", { posting: { url: job.url, company: job.company, title: job.role }, documents: { cv: CV } }, "cli"), new RegExp(`already.*${job.id}`, "s"));
});

test("a posting that is closed is dropped before an agent sees it", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("apply_to_job", { posting: CLOSED, documents: { cv: CV } });
  await kit.settle(id, "closed");
  assert.equal((await kit.agent("next_task")).task, null);
});

test("what is missing is named before anything starts", async (t) => {
  const kit = await alone(t, { agent: "none", answers: false });
  await assert.rejects(kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } }), /agent/i);
  setSetting(kit.data, "agent.start", "claude");
  await assert.rejects(kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } }), /answers/i);
  await kit.give("save_answer", NOTICE);
  await assert.rejects(kit.give("apply_to_job", { posting: FIRST, documents: {} }), /CV/);
  const text = join(kit.data, "cv.pdf");
  writeFileSync(text, "not a PDF");
  await assert.rejects(kit.give("apply_to_job", { posting: FIRST, documents: { cv: { path: text } } }), /not a PDF/);
  const broken = { content: Buffer.from("%PDF-1.4 cut off").toString("base64") };
  await assert.rejects(kit.give("apply_to_job", { posting: FIRST, documents: { cv: broken } }), { name: "Refusal", message: /cannot be read/ });
  assert.deepEqual((await kit.give("list_ledger")).jobs, []);
});

/** Puts jobs into the job list as a source's read does. */
function find(kit: Alone, ...postings: Partial<FoundPosting>[]): void {
  const db = openCoreDatabase(kit.data);
  const full = postings.map((p, i) => ({ id: `p${i}`, source: "greenhouse", sourceId: String(i), board: "mockco", company: "MockCo", title: FIRST.title, location: "Berlin", description: "", postedAt: NOW, applyUrl: FIRST.url, contentHash: String(i), ...p }) as FoundPosting);
  transaction(db, () => takeFound(db, { postings: full, complete: null }, NOW));
  db.close();
}

test("a job of the job list is applied to on the company's own page, not the job board's", async (t) => {
  const kit = await alone(t);
  find(kit, { source: "linkedin", board: "linkedin", location: "Berlin, Germany", applyUrl: "https://www.linkedin.com/jobs/view/1" }, {});
  const [job] = (await kit.give("search_jobs")).jobs;
  assert.equal(job.links.length, 2);
  const { id, warnings } = await kit.give("apply_to_job", { job: job.id, documents: { cv: CV } });
  assert.deepEqual(warnings, []);
  assert.equal((await kit.give("list_asked_applications")).applications[0].url, FIRST.url);
  await kit.settle(id, "staged");
  assert.equal((await kit.agent("next_task")).task.system, "greenhouse");
  await assert.rejects(kit.give("apply_to_job", { job: "found-99", documents: { cv: CV } }), /no job found-99/);
});

test("what the saved searches would leave out is a warning, not a refusal", async (t) => {
  const kit = await alone(t, { searches: true });
  find(kit, { title: "Head of Sales", location: "Tokyo, Japan" });
  const [job] = (await kit.give("search_jobs")).jobs;
  const { id, warnings } = await kit.give("apply_to_job", { job: job.id, documents: { cv: CV } });
  assert.ok(warnings.length > 0);
  assert.deepEqual((await kit.give("list_asked_applications")).applications.map((a: any) => [a.id, a.warnings]), [[id, warnings]]);
});

test("a set Tailor made is sent as it is, with the letter's text for a text field", async (t) => {
  const kit = await alone(t);
  seedApprovedBase(kit.data);
  Object.assign(kit.env, { AUTOPILOT_CV_SCRIPT: FAKE_CV, AUTOPILOT_CLAUDE_COMMAND: baseWriter(kit.dir, kit.data) });
  const { id: made } = await kit.give("make_documents", { posting: { ...FIRST, text: "We build services in Python. Your profile: experience with Python and English." } });
  await assert.rejects(kit.give("apply_to_job", { documents: { made } }), /not ready/);
  const halt = kit.orchestrate();
  for (const end = Date.now() + 20_000; Date.now() < end && (await kit.give("get_made_documents", { id: made })).made.state !== "ready"; ) await sleep(20);
  await halt();
  const { id } = await kit.give("apply_to_job", { documents: { made } });
  await kit.settle(id, "staged");
  const { task } = await kit.agent("next_task");
  assert.deepEqual([task.applyUrl.endsWith("/mockco/jobs/1001"), task.documents.documents.map((d: any) => d.id)], [true, ["cv", "cover-letter"]]);
  assert.match(task.documents.letter.text, /Kind regards/);
  await assert.rejects(kit.give("apply_to_job", { documents: { made, cv: CV } }), /not both/);
});

test("an agent is started for what was asked, though no run is open, and not while one is there", async (t) => {
  const launched: unknown[] = [];
  const kit = await alone(t, { launchAgent: (harness, mode) => void launched.push([harness, mode]) });
  const { id } = await kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } });
  await kit.settle(id, "staged");
  const looks = async (): Promise<void> => {
    const halt = kit.orchestrate();
    await sleep(250);
    await halt();
  };
  await looks();
  assert.deepEqual(launched, [["claude", "asked"]], "at once, and once");
  const { task } = await kit.agent("next_task");
  await kit.agent("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA" });
  // Handed back, it is worked again by the agent that is still there, or by a new one once that has gone.
  await kit.give("hand_back_job", { job_id: id, reason: "solved" });
  await looks();
  assert.equal(launched.length, 1, "an agent called within the last minute");
  kit.pass(2);
  await looks();
  assert.equal(launched.length, 2);
  assert.equal((await kit.agent("next_task")).task.jobId, id);
});

test("an application that is only tried again when something is fixed does not keep the service awake", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } });
  assert.equal(kit.core.askedAtWork(), true);
  const db = openCoreDatabase(kit.data);
  db.prepare("UPDATE core_jobs SET state = 'retrying', stopped_at = 'staged', why = 'waiting for: the browser', retry_at = NULL WHERE number = ?").run(Number(id.slice(4)));
  db.close();
  assert.equal(kit.core.askedAtWork(), false);
});

test("an application that failed for a reason of its own is tried again, whatever the profile's searches are", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("apply_to_job", { posting: FIRST, documents: { cv: CV } });
  await kit.settle(id, "staged");
  const { task } = await kit.agent("next_task");
  await kit.agent("report_task", { task_id: task.id, outcome: "failed", reason: "the page would not load" });
  assert.equal((await kit.give("get_job", { job_id: id })).progress.why, "the page would not load");
  assert.equal(kit.core.askedAtWork(), true, "its next try is due soon");
  kit.pass(2);
  await kit.settle(id, "applying");
  assert.equal((await kit.agent("next_task")).task.jobId, id);
});
