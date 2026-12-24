// The session plain `otium` opens: what its screen shows of Autopilot, what its words and
// keys do to a job, and what it says when something moves while the user watches.

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { createSession } from "../src/cli/session.ts";
import { tailoringCore } from "./core-tasks-kit.ts";

async function open(t: TestContext) {
  const kit = await tailoringCore(t);
  const started: string[][] = [];
  const opened: string[] = [];
  const session = createSession({
    version: "9.9.9",
    core: kit.core,
    services: () => ({ running: ["pipeline", "review"], awake: false }),
    launch: async (args) => (started.push(args), 0),
    openUrl: async (url) => void opened.push(url),
    color: false,
  });
  /** A job handed to the user, as an agent that met a CAPTCHA leaves it. */
  const flag = async (): Promise<string> => {
    const task = (await kit.give("next_task"))["task"];
    await kit.give("report_task", { task_id: task.id, outcome: "needs_you", reason: "a CAPTCHA" });
    return task.jobId;
  };
  const job = async (id: string) => (await kit.give("get_job", { job_id: id }))["progress"];
  return { kit, session, started, opened, flag, job };
}

test("the screen shows the services, how far Autopilot is, who works and what needs you", async (t) => {
  const { kit, session, flag } = await open(t);
  const id = await flag();
  await kit.give("next_task");
  const screen = await session.screen();
  assert.match(screen, /Otium v9\.9\.9/);
  assert.match(screen, /running: pipeline, review/);
  assert.match(screen, /Autopilot is on: \d of \d in the last 24 hours/);
  assert.match(screen, /a is working on job-\d+ Scored GmbH \(tailor\)/);
  assert.match(screen, /Needs you \(1\)\n\s+1 {2}Scored GmbH.+\n\s+a CAPTCHA/);
  assert.ok(screen.includes(id));
});

test("a key and a number act on the job the screen listed there", async (t) => {
  const { session, flag, job, opened } = await open(t);
  const id = await flag();
  await session.screen();
  await session.line("o 1");
  assert.equal(opened.length, 1);
  assert.match((await session.line("h 1 solved it")).text, /handed back/i);
  assert.notEqual((await job(id)).state, "needs_you");
});

test("skip works by job id too, and a refusal or a number not listed is said, not thrown", async (t) => {
  const { session, flag, job } = await open(t);
  const id = await flag();
  await session.screen();
  assert.match((await session.line(`/retry_job --job_id ${id}`)).text, /not retrying/i, "a job that needs the user is not retried");
  assert.match((await session.line("s 7")).text, /no job 7/i);
  await session.line(`/skip ${id} not for me`);
  assert.equal((await job(id)).state, "skipped");
});

test("slash commands start the services through the launcher, switch Autopilot, reach every core command and leave", async (t) => {
  const { session, started, kit } = await open(t);
  await session.line("/start");
  assert.deepEqual(started, [["start"]]);
  assert.match((await session.line("/get_autopilot")).text, /on: yes/);
  for (const [word, on, practice] of [["practice", true, true], ["on", true, false], ["off", false, false]] as const) {
    await session.line(`/autopilot ${word}`);
    const now = await kit.give("get_autopilot");
    assert.deepEqual([now["on"], now["practice"] && now["on"]], [on, practice]);
  }
  assert.match((await session.line("/autopilot")).text, /Say \/autopilot on/);
  assert.match((await session.line("/help")).text, /\/autopilot on\|practice\|off/);
  assert.match((await session.line("/stauts")).text, /\/status/);
  assert.equal((await session.line("/quit")).quit, true);
});

test("Tab completes slash commands", async (t) => {
  const { session } = await open(t);
  const approving = session.complete("/ap")[0];
  assert.ok(approving.includes("/approve_base_cv") && !approving.some((c) => c === "/approve" || c === "/approve_job"), String(approving));
  assert.deepEqual(session.complete("hello")[0], []);
});

test("a change is told once, and nothing while it stands still", async (t) => {
  const { session, flag } = await open(t);
  await session.screen();
  assert.equal(await session.news(), null);
  await flag();
  assert.match((await session.news()) ?? "", /1 job needs you/);
  assert.equal(await session.news(), null);
});
