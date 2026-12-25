// What the user's own setup and the computer lack for applying: said by the modules command with what
// to do, the same on the agent tools, the dashboard's HTTP API and the CLI, and the health checks of
// what lies outside Otium.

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

const lacksOf = async (give: (name: string) => Promise<Record<string, any>>, module: string): Promise<{ what: string; fix: string }[]> => (await give("modules"))["modules"].find((m: any) => m.module === module).lacks;

test("a ready directory lacks nothing of the user's setup", async (t) => {
  const { give } = ready(t);
  assert.deepEqual(await lacksOf(give, "search"), []);
  assert.deepEqual((await lacksOf(give, "apply")).map((l) => l.what), ["No agent is chosen to fill in the forms.", "No answers to the usual screening questions are kept yet."]);
});

const BROKEN: [what: string, breaks: (data: string) => void, env: Record<string, string>, says: RegExp][] = [
  ["no profile is kept", (d) => hideFacts(d, true), {}, /No profile is kept yet/],
  ["the tracker cannot be read", (d) => (mkdirSync(join(d, "applications"), { recursive: true }), writeFileSync(join(d, "applications", "tracker.yml"), "- company: [")), {}, /^tracker: /],
  ["no model is named", () => undefined, { AUTOPILOT_MODEL_MODELS: "" }, /^model: .*model\.models/],
  ["the pipeline token is missing", () => undefined, { AUTOPILOT_PIPELINE_TOKEN: "", AUTOPILOT_PIPELINE_TOKEN_FILE: "/nowhere/pipeline.token" }, /^pipeline token: /],
  ["a documents.yml of an earlier version is left and nothing is uploaded", (d) => (noDocuments(d), writeFileSync(join(d, "documents.yml"), "documents: []\n")), {}, /^documents: .*documents\.yml is no longer read.*Documents page/],
];

/** Takes the uploaded documents and their settings away; no command does, as their versions are kept for good. */
function noDocuments(data: string): void {
  const db = new DatabaseSync(join(data, "otium.db"));
  db.exec("DROP TRIGGER core_documents_no_delete; DROP TRIGGER core_document_settings_no_delete; DELETE FROM core_documents; DELETE FROM core_document_settings");
  db.close();
}

for (const [what, breaks, env, says] of BROKEN) {
  test(`applying says what to do when ${what}, and Search now does not apply`, async (t) => {
    const { data, give } = ready(t, env);
    const before = await lacksOf(ready(t).give, "apply");
    breaks(data);
    const found = (await lacksOf(give, "apply")).filter((l) => !before.some((b) => b.what === l.what));
    assert.equal(found.length, 1, JSON.stringify(found));
    assert.match(`${found[0]?.what} ${found[0]?.fix}`, says);
    await assert.rejects(give("search_and_apply_now"));
  });
}

test("an agent with a model of its own needs no model endpoint", async (t) => {
  const { data, give } = ready(t, { AUTOPILOT_MODEL_API: "", AUTOPILOT_MODEL_MODELS: "" });
  const setAgent = (agent: string): void => {
    const settings = Settings.open(data);
    settings.apply({ set: { "agent.start": agent } }, "cli");
    settings.close();
  };
  const lacks = async (): Promise<string> => (await lacksOf(give, "apply")).map((l) => l.what).join("\n");
  setAgent("hermes");
  assert.match(await lacks(), /model/);
  setAgent("claude");
  await give("check_health");
  assert.doesNotMatch(await lacks(), /model/);
});

test("a documents.yml left beside uploaded documents is no problem", async (t) => {
  const { data, give } = ready(t);
  writeFileSync(join(data, "documents.yml"), "documents: []\n");
  assert.ok(!(await lacksOf(give, "apply")).some((l) => /documents/.test(l.what)));
});

test("a portal without a logged-in session is said and left out, and the others are read", async (t) => {
  const { data, sessions, give } = ready(t);
  const settings = Settings.open(data);
  settings.apply({ set: { "search.job_boards.sites": ["linkedin", "xing", "stepstone", "indeed"], "agent.start": "claude" } }, "test");
  settings.close();
  writeFileSync(
    sessions,
    JSON.stringify({
      linkedin: { status: "logged-in", checkedAt: NOW },
      xing: { status: "logged-out", checkedAt: NOW },
      stepstone: { status: "logged-in", checkedAt: "2026-11-01T08:00:00.000Z" },
    }),
  );
  const answer = await give("search_now", { sources: ["linkedin", "xing", "stepstone", "indeed"] });
  assert.deepEqual(answer["reading"], ["linkedin"], JSON.stringify(answer));
  assert.deepEqual(answer["leftOut"].map((l: any) => l.source), ["xing", "stepstone", "indeed"]);
  assert.match(answer["leftOut"][0].why, /otium login xing/);
});

test("MCP, HTTP and the CLI say the same is missing", async (t) => {
  const { all, data } = await startCore(t);
  hideFacts(data, true);
  const said = [];
  for (const surface of all) said.push((await surface.give("modules")).data["modules"]);
  assert.match(JSON.stringify(said[0]), /No profile is kept yet/);
  assert.deepEqual([said[1], said[2]], [said[0], said[0]]);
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
  agent?: string;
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
  if (o.agent) {
    const settings = Settings.open(data);
    settings.apply({ set: { "agent.start": o.agent } }, "test");
    settings.close();
  }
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
      AUTOPILOT_LAUNCHCTL: "/usr/bin/true",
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

test("health: an agent with a model of its own does not need the endpoint", async (t) => {
  const { check } = healthy(t, { model: { state: () => "down", error: () => "connection refused", check: async () => undefined }, agent: "claude" });
  assert.deepEqual([(await check("agent model")).level, (await check("agent model")).detail], ["ok", "The agent brings a model of its own."]);
});

test("health: a job of an earlier version is reported, one schedule is not", async (t) => {
  const { agents, give, check } = healthy(t, { model: UP });
  assert.match((await check("scheduler")).detail, /No schedule is set/);
  await give("set_schedule", { days: ["mon"], time: "08:00" });
  assert.match((await check("scheduler")).detail, /The schedule starts Otium/);
  writeFileSync(join(agents, "dev.otium.nightly.plist"), "");
  const old = await check("scheduler");
  assert.equal(old.level, "warn");
  assert.match(old.detail, /The old nightly job is still installed/);
  assert.match(old.fix, /set_schedule.*remove_schedule/);
});

test("health: with a missing headless shell nothing is tailored, with that reason, and the result is kept", async (t) => {
  const { give } = healthy(t, { model: UP, env: { PLAYWRIGHT_BROWSERS_PATH: "/nowhere" } });
  await give("check_health");
  const lack = (await lacksOf(give, "tailor")).find((l) => l.what.startsWith("cv browser"));
  assert.match(lack?.what ?? "", /Playwright's headless shell .* is not installed/);
  assert.match(lack?.fix ?? "", /npx playwright install chromium/);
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
  // The model is watched only while Autopilot has a use for it.
  await give("set_autopilot", { on: true, practice: true });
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
