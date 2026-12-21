// Preflight on the core: what refuses a run start, what only leaves a portal out of the
// run, and that the agent tools, the dashboard's HTTP API and the CLI answer with one
// checklist.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { test, type TestContext } from "node:test";

import type { MailSource } from "../src/accounts/mail.ts";
import { openCore, type ModelWatch } from "../src/core/core.ts";
import { Settings } from "../src/settings/store.ts";
import { hideFacts, makeReady, MODEL_ENV, startCore } from "./core-kit.ts";
import { PipelineHarness } from "./harness.ts";

const NOW = "2026-12-02T08:00:00.000Z";

/** A core over a ready user data directory of its own, for breaking one thing at a time. */
function ready(t: TestContext, env: Record<string, string> = {}) {
  const data = mkdtempSync(join(tmpdir(), "autopilot-preflight-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  makeReady(data);
  const sessions = join(data, "board-sessions.json");
  const core = openCore(data, () => new Date(NOW), {
    boardSessions: sessions,
    env: { ...MODEL_ENV, AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64), ...env },
  });
  t.after(() => core.close());
  const give = (name: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> => core.give(name, input, "cli");
  return { data, sessions, give };
}

const failed = (report: Record<string, any>): string[] => report["checks"].filter((c: any) => !c.ok).map((c: any) => c.name);

test("a ready directory passes every required check and the run starts", async (t) => {
  const { give } = ready(t);
  const report = (await give("preflight"))["preflight"];
  assert.equal(report.ok, true);
  assert.deepEqual(
    report.checks.filter((c: any) => c.required).map((c: any) => [c.name, c.ok, c.fix]),
    ["profile", "tracker", "model", "pipeline token"].map((name) => [name, true, null]),
  );
  assert.equal((await give("start_run"))["run"].id, "run-1");
});

const BROKEN: [what: string, check: string, breaks: (data: string) => void, env: Record<string, string>, says: RegExp][] = [
  ["no profile is kept", "profile", (d) => hideFacts(d, true), {}, /No profile is kept yet/],
  ["the tracker cannot be read", "tracker", (d) => (mkdirSync(join(d, "applications"), { recursive: true }), writeFileSync(join(d, "applications", "tracker.yml"), "- company: [")), {}, /tracker/],
  ["no model is named", "model", () => undefined, { AUTOPILOT_MODEL_MODELS: "" }, /model\.models/],
  ["the pipeline token is missing", "pipeline token", () => undefined, { AUTOPILOT_PIPELINE_TOKEN: "", AUTOPILOT_PIPELINE_TOKEN_FILE: "/nowhere/pipeline.token" }, /token/],
];

for (const [what, check, breaks, env, says] of BROKEN) {
  test(`a run is refused when ${what}`, async (t) => {
    const { data, give } = ready(t, env);
    breaks(data);
    const report = (await give("preflight"))["preflight"];
    assert.equal(report.ok, false);
    assert.deepEqual(failed(report).filter((n) => !n.startsWith("portal ")), [check]);
    const found = report.checks.find((c: any) => c.name === check);
    assert.match(`${found.detail} ${found.fix}`, says);
    await assert.rejects(() => give("start_run"), (error: Error) => error.message.includes(`- ${check}: `));
    assert.equal((await give("get_status"))["run"], null);
  });
}

test("a documents.yml of an earlier version refuses a run until the documents are uploaded", async (t) => {
  const data = mkdtempSync(join(tmpdir(), "autopilot-preflight-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  makeReady(data, false);
  writeFileSync(join(data, "documents.yml"), "documents: []\n");
  const core = openCore(data, () => new Date(NOW), { boardSessions: join(data, "board-sessions.json"), env: { ...MODEL_ENV, AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64) } });
  t.after(() => core.close());
  const report = (await core.give("preflight", {}, "cli") as Record<string, any>)["preflight"];
  assert.equal(report.ok, false);
  const found = report.checks.find((c: any) => c.name === "documents");
  assert.match(`${found.detail} ${found.fix}`, /documents\.yml is no longer read.*Documents page/);
  await assert.rejects(() => core.give("start_run", {}, "cli"), /- documents: /);
});

test("a documents.yml left beside uploaded documents refuses nothing", async (t) => {
  const { data, give } = ready(t);
  writeFileSync(join(data, "documents.yml"), "documents: []\n");
  assert.equal((await give("preflight"))["preflight"].ok, true);
  assert.equal((await give("start_run"))["run"].id, "run-1");
});

test("a portal without a logged-in session is reported and left out, and the run still starts", async (t) => {
  // The stored settings name no job board until the user asks for one, so this one is seeded.
  const { data, sessions, give } = ready(t);
  const settings = Settings.open(data);
  settings.apply({ set: { "search.job_boards.keywords": ["AI Engineer"], "search.job_boards.sites": ["linkedin", "xing", "stepstone", "indeed"] } }, "test");
  settings.close();
  writeFileSync(
    sessions,
    JSON.stringify({
      linkedin: { status: "logged-in", checkedAt: NOW },
      xing: { status: "logged-out", checkedAt: NOW },
      stepstone: { status: "logged-in", checkedAt: "2026-11-01T08:00:00.000Z" },
    }),
  );
  const started = await give("start_run");
  assert.deepEqual(started["run"].leftOut, ["xing", "stepstone", "indeed"]);
  assert.equal(started["preflight"].ok, true);
  assert.deepEqual(failed(started["preflight"]), ["portal xing", "portal stepstone", "portal indeed"]);
  assert.match(started["preflight"].checks.find((c: any) => c.name === "portal xing").fix, /otium login xing/);
  assert.deepEqual((await give("get_status"))["run"].leftOut, ["xing", "stepstone", "indeed"]);
});

test("MCP, HTTP and the CLI return the same checklist and the same refusal", async (t) => {
  const { all, data, sessions } = await startCore(t);
  writeFileSync(sessions, JSON.stringify({ linkedin: { status: "logged-in", checkedAt: new Date().toISOString() } }));
  hideFacts(data, true);
  const lists = [];
  const refusals = [];
  for (const surface of all) {
    lists.push((await surface.give("preflight")).data["preflight"]);
    refusals.push((await surface.give("start_run")).refused);
  }
  assert.deepEqual(lists[0].leftOut, ["xing"]);
  assert.equal(lists[0].ok, false);
  assert.deepEqual(lists[1], lists[0]);
  assert.deepEqual(lists[2], lists[0]);
  assert.match(String(refusals[0]), /profile/);
  assert.deepEqual(refusals, [refusals[0], refusals[0], refusals[0]]);
});

// Health: what every job depends on outside Otium. Each check is broken on its own here, over a
// directory where every other dependency is present.

const PLAYWRIGHT_CORE = dirname(createRequire(import.meta.url).resolve("playwright-core/package.json"));
const SHELL = (JSON.parse(readFileSync(join(PLAYWRIGHT_CORE, "browsers.json"), "utf8")) as { browsers: { name: string; revision: string }[] }).browsers.find((b) => b.name === "chromium-headless-shell")?.revision;

interface HealthOptions {
  env?: Record<string, string>;
  mail?: MailSource | null;
  model?: ModelWatch;
  accounts?: { address: string; reserve?: string };
}

/** A core whose machine has every dependency: a headless shell, Chrome, the writer, no schedule. */
function healthy(t: TestContext, o: HealthOptions = {}) {
  const data = mkdtempSync(join(tmpdir(), "autopilot-health-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  makeReady(data);
  const browsers = join(data, "browsers");
  mkdirSync(join(browsers, `chromium_headless_shell-${SHELL}`), { recursive: true });
  writeFileSync(join(browsers, `chromium_headless_shell-${SHELL}`, "INSTALLATION_COMPLETE"), "");
  const agents = join(data, "LaunchAgents");
  mkdirSync(agents);
  if (o.accounts) {
    const settings = Settings.open(data);
    settings.apply({ set: { "pipeline.accounts.address": o.accounts.address, ...(o.accounts.reserve ? { "pipeline.accounts.reserve": o.accounts.reserve } : {}) } }, "test");
    settings.close();
  }
  const clock = { now: new Date(NOW) };
  const core = openCore(data, () => clock.now, {
    boardSessions: join(data, "board-sessions.json"),
    env: {
      ...MODEL_ENV,
      AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64),
      PLAYWRIGHT_BROWSERS_PATH: browsers,
      AUTOPILOT_CHROME_APP: process.execPath,
      AUTOPILOT_CLAUDE_COMMAND: process.execPath,
      AUTOPILOT_LAUNCH_AGENTS: agents,
      ...o.env,
    },
    ...(o.mail === undefined ? {} : { mail: { source: o.mail, senders: {} } }),
    ...(o.model ? { model: o.model } : {}),
  });
  t.after(() => core.close());
  const give = (name: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> => core.give(name, input, "cli");
  const check = async (name: string): Promise<Record<string, any>> => ((await give("check_health"))["health"] as Record<string, any>[]).find((h) => h.name === name) as Record<string, any>;
  return { data, agents, clock, core, give, check };
}

const UP: ModelWatch = { state: () => "up", error: () => null, check: async () => undefined };

/** A mailbox that offers one mail per address listed in `mailTo`, holding a code that must never be shown. */
function mailbox(mailTo: string[], opened: string[]): MailSource {
  return {
    async find(query) {
      if (!mailTo.includes(query.to)) return [];
      const id = `box:${query.to}`;
      if (query.skip?.(id)) return [];
      opened.push(id);
      return [{ id, from: "noreply@portal.example", receivedAt: NOW, subject: "Your code 482913", text: "Your code 482913" }];
    },
  };
}

test("health: every dependency present is ok, and the results are kept for health to read", async (t) => {
  const opened: string[] = [];
  const { give } = healthy(t, { mail: mailbox(["jobs@example.org"], opened), model: UP, accounts: { address: "jobs@example.org" } });
  const checked = (await give("check_health"))["health"] as Record<string, any>[];
  assert.deepEqual(
    checked.map((h) => [h.name, h.level, h.required]),
    [
      ["cv browser", "ok", true],
      ["proxy chrome", "ok", false],
      ["mailbox", "ok", true],
      ["writer model", "ok", true],
      ["judge model", "ok", true],
      ["mail reader model", "ok", false],
      ["agent model", "ok", false],
      ["scheduler", "ok", false],
      ["stopped run", "ok", false],
    ],
  );
  assert.deepEqual(opened, [], "no mail is opened to check the mailbox");
  assert.deepEqual((await give("health"))["health"], checked);
});

const BROKEN_HEALTH: [what: string, check: string, level: string, o: (data: string) => HealthOptions, says: RegExp][] = [
  ["the headless shell is missing", "cv browser", "fail", () => ({ env: { PLAYWRIGHT_BROWSERS_PATH: "/nowhere" } }), /headless shell .* is not installed/],
  ["Chrome is missing", "proxy chrome", "fail", () => ({ env: { AUTOPILOT_CHROME_APP: "/nowhere/Google Chrome" } }), /Google Chrome is not installed/],
  ["the writer's program is missing", "writer model", "fail", () => ({ env: { AUTOPILOT_CLAUDE_COMMAND: "/nowhere/claude" } }), /not found on this computer/],
  ["the agent's model is down", "agent model", "fail", () => ({ model: { state: () => "down", error: () => "connection refused", check: async () => undefined } }), /unreachable: connection refused/],
  [
    "the mailbox cannot be read",
    "mailbox",
    "fail",
    () => ({ accounts: { address: "jobs@example.org" }, mail: { find: async () => Promise.reject(new Error("Mailflare could not be reached.")) } }),
    /could not be read for the account address: Mailflare could not be reached/,
  ],
  ["no mail reached the reserve for a week", "mailbox", "warn", () => ({ accounts: { address: "jobs@example.org", reserve: "spare@example.org" }, mail: mailbox(["jobs@example.org"], []) }), /No mail reached the reserve address in the last 168 hours/],
  ["an address is set but no mailbox is", "mailbox", "warn", () => ({ accounts: { address: "jobs@example.org" }, mail: null }), /no mailbox is configured/],
];

for (const [what, name, level, options, says] of BROKEN_HEALTH) {
  test(`health: ${what} is ${level}, with what to do`, async (t) => {
    const { check } = healthy(t, { model: UP, ...options("") });
    const found = await check(name);
    assert.equal(found.level, level);
    assert.match(found.detail, says);
    assert.ok(found.fix.length > 0);
    assert.doesNotMatch(JSON.stringify(found), /482913/);
  });
}

test("health: two schedules installed warn, one does not", async (t) => {
  const { agents, check } = healthy(t, { model: UP });
  writeFileSync(join(agents, "dev.otium.core-run.plist"), "");
  assert.match((await check("scheduler")).detail, /One schedule is installed: the core schedule/);
  writeFileSync(join(agents, "dev.otium.nightly.plist"), "");
  const both = await check("scheduler");
  assert.equal(both.level, "warn");
  assert.match(both.detail, /the core schedule and the old nightly job/);
  assert.match(both.fix, /set_schedule|remove_schedule/);
});

test("health: a run stopped past the threshold with jobs left half done is listed", async (t) => {
  const { data, clock, give, check } = healthy(t, { model: UP });
  const run = (await give("start_run"))["run"];
  await give("stop_run", { run_id: run.id });
  // No command leaves a job in applying without an agent working it, so one is seeded.
  const db = new DatabaseSync(join(data, "otium.db"));
  db.prepare("INSERT INTO core_ledger (number, company, role, url, status, added_at, updated_at) VALUES (900, 'Acme', 'Engineer', 'https://acme.example/jobs/1', 'Drafting', ?, ?)").run(NOW, NOW);
  db.prepare("INSERT INTO core_jobs (number, state) VALUES (900, 'applying')").run();
  db.close();
  assert.match((await check("stopped run")).detail, /less than 12 hours/);
  clock.now = new Date(Date.parse(NOW) + 13 * 3_600_000);
  const late = await check("stopped run");
  assert.equal(late.level, "warn");
  assert.match(late.detail, /run-1 has been stopped since .* with 1 job left half done: job-900 \(applying\)/);
});

test("health: a missing headless shell refuses the run start once, with that reason, and the result is kept", async (t) => {
  const { give } = healthy(t, { model: UP, env: { PLAYWRIGHT_BROWSERS_PATH: "/nowhere" } });
  await assert.rejects(() => give("start_run"), (error: Error) => /- cv browser: Playwright's headless shell .* is not installed/.test(error.message) && /npx playwright install chromium/.test(error.message));
  assert.equal((await give("get_status"))["run"], null);
  const kept = ((await give("health"))["health"] as Record<string, any>[]).find((h) => h.name === "cv browser");
  assert.equal(kept?.level, "fail");
});

test("health: a loop that fails over and over writes one event a minute, with the count", async (t) => {
  let failures = 0;
  const broken: ModelWatch = {
    state: () => {
      failures++;
      throw new Error("the model controller is broken");
    },
    error: () => null,
    check: async () => undefined,
  };
  const { core, clock, give } = healthy(t, { model: broken });
  await give("start_run");
  const halt = core.orchestrate(5);
  t.after(halt);
  const loopEvents = async () => ((await give("health"))["events"] as Record<string, any>[]).filter((e) => e.kind === "loop_error" && e.subject.id === "loop:model watch");
  while (failures < 5) await sleep(5);
  assert.deepEqual((await loopEvents()).map((e) => [e.reason, e.change.to]), [["the model controller is broken", "1 failure"]]);
  const before = failures;
  clock.now = new Date(Date.parse(NOW) + 61_000);
  while (failures < before + 2) await sleep(5);
  const events = await loopEvents();
  assert.equal(events.length, 2, "one more event once the minute has passed, not one per failure");
  assert.ok(Number(/^(\d+) failures$/.exec(events[0]?.change.to)?.[1]) >= 2, "the failures held back are counted into it");
});

test("health: the service's starts, stops and a crash are events", async (t) => {
  const pipeline = new PipelineHarness();
  t.after(() => pipeline.dispose());
  await pipeline.start();
  await pipeline.stop();
  await pipeline.start();
  await pipeline.crash();
  await pipeline.start();
  const events = (await pipeline.call("health")).data["events"] as Record<string, any>[];
  assert.deepEqual(
    events.filter((e) => e.subject.id === "service").map((e) => e.kind).reverse(),
    ["service_started", "service_stopped", "service_started", "service_ended_unseen", "service_started"],
  );
  assert.match(events.find((e) => e.kind === "service_stopped")?.reason, /SIGTERM/);
});
