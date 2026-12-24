// An application asked for by hand while a run is there: it goes first, never waits for a stopped
// run, is sent even when the run is dry, and is held to a job board's cap like any other. The
// browser is a fake and the forms are the mock application site's.

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { startMockSite } from "../src/mock-site/server.ts";
import { applyingCore, FAKE_CV, fakeBrowser, setSetting } from "./core-apply-kit.ts";
import { tailoringCore, type TaskKit } from "./core-tasks-kit.ts";
import { fakePdf } from "./fake-pdf.ts";
import { NOW } from "./fixture-boards.ts";

const CV = { content: Buffer.from(fakePdf("my own CV"), "latin1").toString("base64") };
const POSTING = { url: "https://job-boards.greenhouse.io/mockco/jobs/1001", company: "MockCo", title: "Machine Learning Engineer" };

/** Makes a run's core ready to take an application by hand. */
async function byHand<K extends TaskKit>(t: TestContext, kit: K) {
  const site = await startMockSite({ now: () => new Date(NOW) });
  t.after(() => site.close());
  kit.env["AUTOPILOT_GREENHOUSE_BOARDS"] = `${site.url}/greenhouse`;
  setSetting(kit.data, "agent.start", "claude");
  await kit.give("save_answer", { question: "What is your notice period?", answer: "none" }, "cli");
  return { ...kit, get core() { return kit.core; }, ask: async (posting = POSTING): Promise<string> => (await kit.give("apply_to_job", { posting, documents: { cv: CV } }, "cli"))["id"] };
}

const send = { target: "e1", element: "Submit application" };

test("a stopped run's application is taken back for one asked for by hand, and goes on when the run does", async (t) => {
  const kit = await byHand(t, await applyingCore(t));
  const left = (await kit.give("next_task"))["task"];
  await kit.give("ready_to_submit", { task_id: left.id, submit_ref: "e1" });
  await kit.give("stop_run", {}, "cli");
  const id = await kit.ask();
  await kit.settle(id, "staged");
  assert.equal(kit.core.heldOutsideRuns(), false);
  const { task, sourcing } = await kit.give("next_task", { worker: "new" });
  assert.deepEqual([task.jobId, sourcing, kit.core.heldOutsideRuns()], [id, false, true]);
  // The stopped run's agent can neither go on with its task nor send what it had filled in.
  await assert.rejects(kit.give("record_submission", { task_id: left.id }), /cancelled/);
  assert.match(kit.core.submitClick("browser_click", send, { url: left.applyUrl, label: "Submit application", signIn: false }) ?? "", /ready_to_submit/);
  await kit.give("report_task", { task_id: task.id, worker: "new", outcome: "needs_you", reason: "a CAPTCHA" });
  assert.equal((await kit.give("next_task"))["task"], null, "the run is stopped");
  await kit.give("resume_run", {}, "cli");
  await kit.settle(left.jobId, "staged");
  assert.equal((await kit.give("next_task"))["task"].jobId, left.jobId);
});

test("an application asked for by hand is sent though the run is a dry one", async (t) => {
  const kit = await byHand(t, await tailoringCore(t, { batch: 1, env: { AUTOPILOT_CV_SCRIPT: FAKE_CV }, browser: fakeBrowser() }));
  await kit.give("stop_run", {}, "cli");
  await kit.give("close_run", {}, "cli");
  await kit.give("start_run", { dry_run: true }, "cli");
  await kit.sourced();
  const id = await kit.ask();
  await kit.settle(id, "staged");
  const { task } = await kit.give("next_task");
  assert.deepEqual([task.jobId, task.kind, task.dryRun], [id, "apply", false]);
  assert.equal((await kit.give("ready_to_submit", { task_id: task.id, submit_ref: "e1" }))["submit"], true);
});

test("a job board's posting is followed first, and waits for the board's cap", async (t) => {
  const kit = await byHand(t, await tailoringCore(t, { batch: 1, browser: fakeBrowser() }));
  await kit.give("stop_run", {}, "cli");
  setSetting(kit.data, "pipeline.caps.xing.applications", 0);
  const id = await kit.ask({ url: "https://www.xing.com/jobs/ai-engineer-1", company: "Fresh GmbH", title: "AI Engineer" });
  await kit.settle(id, "checked_open");
  const first = await kit.give("next_task");
  assert.equal(first["task"]?.kind, "route", JSON.stringify(first));
  assert.equal(first["task"].site, "xing");
});
