// Finding jobs, writing documents and sending applications can each be switched off by the user.
// What is off starts nothing and says so; what waits for it is kept and goes on when it is on again.

import assert from "node:assert/strict";
import { test } from "node:test";

import { clickSubmit, confirmationOf, setSetting } from "./core-apply-kit.ts";
import { autopilotKit, type AutopilotKit } from "./autopilot-kit.ts";
import { fakePdf } from "./fake-pdf.ts";

const PDF = { content: Buffer.from(fakePdf("my own CV"), "latin1").toString("base64") };
const ON = { on: true, reason: "go" };
const off = (kit: AutopilotKit, part: string): void => setSetting(kit.data, `pipeline.parts.${part}`, false);
const on = (kit: AutopilotKit, part: string): void => setSetting(kit.data, `pipeline.parts.${part}`, true);
const lacks = async (kit: AutopilotKit, part: string): Promise<string> => (await kit.give("modules")).modules.find((m: any) => m.module === part).lacks.map((l: any) => `${l.what} ${l.fix}`).join(" ");

/** Asks by hand for a posting of the mock application site, with the user's own CV. */
async function byHand(kit: AutopilotKit): Promise<string> {
  const posting = { url: "https://job-boards.greenhouse.io/mockco/jobs/1001", company: "MockCo", title: "Machine Learning Engineer" };
  return (await kit.give("apply_to_job", { posting, documents: { cv: PDF } })).id;
}

test("each part that is off says so, and where to switch it on", async (t) => {
  const kit = await autopilotKit(t);
  for (const part of ["search", "tailor", "apply"]) {
    assert.doesNotMatch(await lacks(kit, part), /switched off/, part);
    off(kit, part);
    assert.match(await lacks(kit, part), /switched off.*Settings/, part);
    on(kit, part);
  }
});

test("with finding jobs off no source is read, asked for or not, and no agent is sent to a portal", async (t) => {
  const kit = await autopilotKit(t, { set: { "search.job_boards.sites": ["linkedin"] } });
  kit.signIn("linkedin");
  await kit.give("search_now");
  off(kit, "search");
  await assert.rejects(kit.give("search_now"), /Finding jobs is switched off/);
  await kit.looks();
  assert.equal((await kit.agent("next_task")).task, null);
  assert.ok((await kit.give("list_sources")).sources.every((s: any) => s.lastReadAt === null));
  on(kit, "search");
  assert.equal((await kit.agent("next_task")).task?.site, "linkedin");
});

test("with writing off nothing can be asked for, and what was asked for waits", async (t) => {
  const kit = await autopilotKit(t);
  kit.find({}, {});
  const [first, second] = (await kit.give("search_jobs")).jobs;
  await kit.give("make_documents", { job: first.id });
  off(kit, "tailor");
  await assert.rejects(kit.give("make_documents", { job: second.id }), /Writing CVs and letters is switched off/);
  await kit.looks();
  const state = async (): Promise<string> => (await kit.give("list_made_documents")).made[0].state;
  assert.equal(await state(), "waiting");
  assert.equal(kit.core.makingDocuments(), false, "nothing keeps Otium up for it");
  on(kit, "tailor");
  await kit.until(async () => (await state()) !== "waiting", "the documents");
});

test("with sending off an application is refused, and one asked for before waits until it is on", async (t) => {
  const kit = await autopilotKit(t);
  const id = await byHand(kit);
  off(kit, "apply");
  await assert.rejects(byHand(kit), /Sending applications is switched off/);
  await kit.looks();
  assert.equal((await kit.agent("next_task")).task, null);
  assert.equal(kit.core.staysUp(), false, "nothing keeps Otium up for it");
  on(kit, "apply");
  assert.equal((await kit.task("apply")).jobId, id);
});

test("a form in hand when sending is switched off is not sent; one already sent is still proven", async (t) => {
  const kit = await autopilotKit(t);
  const id = await byHand(kit);
  const task = await kit.task("apply");
  const give = (command: string, input: Record<string, unknown> = {}) => kit.agent(command, { task_id: task.id, ...input });
  kit.browser.show(task.applyUrl);
  off(kit, "apply");
  await assert.rejects(give("ready_to_submit", { submit_ref: "e1" }), /switched off.*Do not click Submit/s);
  on(kit, "apply");
  await give("ready_to_submit", { submit_ref: "e1" });
  clickSubmit(kit.core, task.applyUrl);
  off(kit, "apply");
  kit.browser.show(confirmationOf(task.applyUrl));
  await give("record_submission");
  await give("report_task", { outcome: "done" });
  assert.equal((await kit.give("get_job", { job_id: id })).job.status, "Submitted");
});

test("a Submit cleared before sending was switched off is not clicked after", async (t) => {
  const kit = await autopilotKit(t);
  await byHand(kit);
  const task = await kit.task("apply");
  kit.browser.show(task.applyUrl);
  await kit.agent("ready_to_submit", { task_id: task.id, submit_ref: "e1" });
  off(kit, "apply");
  const refused = kit.core.submitClick("browser_click", { target: "e1", element: "Submit application" }, { url: task.applyUrl, label: "Submit application", signIn: false });
  assert.match(refused ?? "", /switched off/);
});

test("Autopilot works only with all three on, says which is off, and goes on by itself", async (t) => {
  const kit = await autopilotKit(t);
  kit.find({});
  for (const [part, name] of [["search", "Finding jobs"], ["tailor", "Writing CVs and letters"], ["apply", "Sending applications"]] as const) {
    off(kit, part);
    await kit.give("set_autopilot", ON);
    assert.match((await kit.state()).waits, new RegExp(`${name} is switched off`));
    await assert.rejects(kit.give("search_and_apply_now"), new RegExp(`${name} is switched off`));
    await kit.looks();
    assert.deepEqual([(await kit.agent("next_task")).task, (await kit.state()).jobs], [null, []], part);
    on(kit, part);
  }
  assert.deepEqual(await kit.work(), ["Firm 1"]);
});
