// The schedule of the core: a launchd job that starts a harness headless to work a run.
// launchctl, the launcher, the launch agents folder and the harnesses are stand-ins, so nothing
// of the user's real launch agents, services or harnesses is touched.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { Settings } from "../src/settings/store.ts";
import { startCore, type Surface } from "./core-kit.ts";

const OLD = '<?xml version="1.0"?><plist><dict><key>Label</key><string>dev.otium.nightly</string></dict></plist>\n';

function machine(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "otium-schedule-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, "home");
  const agents = join(dir, "agents");
  mkdirSync(home);
  mkdirSync(agents);
  writeFileSync(join(agents, "dev.otium.nightly.plist"), OLD);
  const calls = join(dir, "calls");
  const harnessLog = join(dir, "harness");
  const mode = join(dir, "mode");
  writeFileSync(calls, "");
  writeFileSync(harnessLog, "");
  writeFileSync(mode, "0");
  const script = (name: string, body: string): string => {
    const file = join(dir, name);
    writeFileSync(file, `#!/bin/sh\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const env = {
    AUTOPILOT_LAUNCHER: script("launcher", `echo "launcher $*" >> "${harnessLog}"`),
    HOME: home,
    AUTOPILOT_LAUNCH_AGENTS: agents,
    AUTOPILOT_LAUNCHCTL: script("launchctl", `echo "$*" >> "${calls}"`),
    AUTOPILOT_CLAUDE_COMMAND: script("claude", `echo "$*" >> "${harnessLog}"\nif [ "$(cat "${mode}")" = "1" ]; then echo "boom: not logged in"; exit 3; fi`),
    AUTOPILOT_CODEX_COMMAND: script("codex", `echo "codex $*" >> "${harnessLog}"`),
  };
  return { dir, agents, env, calls: () => readFileSync(calls, "utf8").trim().split("\n").filter(Boolean), harness: () => readFileSync(harnessLog, "utf8"), fail: (on: boolean) => writeFileSync(mode, on ? "1" : "0") };
}

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

test("the schedule is set, shown and removed, and the old nightly job is taken away", async (t) => {
  const m = machine(t);
  const { http, cli } = await startCore(t, { env: m.env });
  assert.equal((await done(http, "get_schedule"))["schedule"], null);

  await done(cli, "set_schedule", { harness: "claude", days: ["mon", "wed"], time: "22:30" });
  const shown = (await done(http, "get_schedule"))["schedule"];
  assert.deepEqual({ harness: shown.harness, days: shown.days, time: shown.time, dryRun: shown.dryRun, lastStart: shown.lastStart }, { harness: "claude", days: ["mon", "wed"], time: "22:30", dryRun: true, lastStart: null });
  const plist = readFileSync(join(m.agents, "dev.otium.core-run.plist"), "utf8");
  assert.match(plist, /<key>Weekday<\/key><integer>1<\/integer><key>Hour<\/key><integer>22<\/integer><key>Minute<\/key><integer>30<\/integer>/);
  assert.match(plist, /<key>Weekday<\/key><integer>3<\/integer>/);
  assert.ok(!plist.includes("pipeline-token") || !/Bearer|[0-9a-f]{40}/.test(plist));
  assert.ok(m.calls().some((c) => c.startsWith("bootstrap gui/") && c.endsWith("dev.otium.core-run.plist")), m.calls().join("\n"));

  await done(http, "set_schedule", { harness: "codex", days: ["sat"], time: "07:05", dry_run: false });
  const changed = (await done(http, "get_schedule"))["schedule"];
  assert.deepEqual({ harness: changed.harness, days: changed.days, time: changed.time, dryRun: changed.dryRun }, { harness: "codex", days: ["sat"], time: "07:05", dryRun: false });

  await done(cli, "remove_schedule");
  assert.equal((await done(http, "get_schedule"))["schedule"], null);
  assert.ok(!existsSync(join(m.agents, "dev.otium.core-run.plist")));
  assert.ok(!existsSync(join(m.agents, "dev.otium.nightly.plist")), "two schedules would start runs twice");
  assert.ok(m.calls().some((c) => c.startsWith("bootout gui/") && c.endsWith("/dev.otium.nightly")), m.calls().join("\n"));
});

test("what launchd starts calls the harness headless with no model chosen, and a failed start is shown with its log", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  await done(http, "set_schedule", { harness: "claude", days: ["mon"], time: "22:30" });
  const wrapper = (await done(http, "get_schedule"))["schedule"].wrapper as string;
  const run = () => {
    try {
      execFileSync("/bin/bash", [wrapper], { env: { PATH: "/usr/bin:/bin", HOME: join(m.dir, "home"), AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64) }, stdio: "ignore" });
    } catch {
      // The failed start is what the next check looks at.
    }
  };
  run();
  const called = m.harness();
  assert.match(called, /-p .*otium-run/);
  assert.match(called, /dry run/i);
  assert.ok(!/--model|-m /.test(called), called);
  const good = (await done(http, "get_schedule"))["schedule"].lastStart;
  assert.equal(good.ok, true);

  m.fail(true);
  run();
  const bad = (await done(http, "get_schedule"))["schedule"].lastStart;
  assert.equal(bad.ok, false);
  assert.equal(bad.exit, 3);
  assert.match(bad.log, /boom: not logged in/);
});

test("a time, a day or a harness that does not exist is refused and nothing is written", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  for (const input of [{ harness: "claude", days: ["mon"], time: "25:00" }, { harness: "claude", days: ["someday"], time: "22:30" }, { harness: "claude", days: [], time: "22:30" }, { harness: "opencode", days: ["mon"], time: "22:30" }]) {
    assert.notEqual((await http.give("set_schedule", input)).refused, null, JSON.stringify(input));
  }
  assert.ok(!existsSync(join(m.agents, "dev.otium.core-run.plist")));
  assert.deepEqual(m.calls(), []);
  const missing = await http.give("set_schedule", { harness: "claude", days: ["mon"], time: "22:30" });
  assert.equal(missing.refused, null);
  rmSync(m.env.AUTOPILOT_CLAUDE_COMMAND);
  assert.match((await http.give("set_schedule", { harness: "claude", days: ["tue"], time: "22:30" })).refused ?? "", /^Claude Code is not found on this computer/);
});

test("an agent is started now in the background, the way the schedule starts one, and an unknown harness is refused", async (t) => {
  const m = machine(t);
  const { http, mcp } = await startCore(t, { env: m.env });
  const started = await done(http, "start_agent", { harness: "claude" });
  assert.equal(started["harness"], "claude");
  for (let i = 0; i < 100 && m.harness() === ""; i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(m.harness(), /Use the otium-run skill\. Start a dry run/, "it is asked for a dry run unless told otherwise");
  assert.ok(existsSync(started["log"]));

  await done(http, "start_agent", { harness: "codex", dry_run: false, force: true });
  for (let i = 0; i < 100 && !m.harness().includes("codex"); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(m.harness(), /codex exec .*Start a run and work it/);
  assert.equal((await mcp.give("start_agent", { harness: "claude" })).refused !== null, true, "an agent may not start agents");
  assert.equal((await http.give("start_agent", { harness: "nobody" })).refused !== null, true);
});

test("an agent started by hand or by the service has its own worker id and never rewrites the schedule's script", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  await done(http, "set_schedule", { harness: "claude", days: ["mon"], time: "22:30", dry_run: true });
  const before = (await done(http, "get_schedule"))["schedule"];
  assert.equal(before.dryRun, true);
  const text = readFileSync(before.wrapper, "utf8");
  await done(http, "start_agent", { harness: "claude", dry_run: false, force: true });
  for (let i = 0; i < 100 && m.harness() === ""; i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(m.harness(), /Your worker id is auto-[0-9a-f]{6}: pass it as worker on every task command/);
  assert.match(m.harness(), /Leave the run open unless the user told you to close it/);
  const after = (await done(http, "get_schedule"))["schedule"];
  assert.equal(after.dryRun, true, "a live start by hand leaves the dry schedule dry");
  assert.equal(readFileSync(after.wrapper, "utf8"), text, "the schedule's script is not rewritten");
});

test("removing the schedule also takes away an old nightly job on its own", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  await done(http, "remove_schedule");
  assert.ok(!existsSync(join(m.agents, "dev.otium.nightly.plist")));
  assert.match((await http.give("remove_schedule")).refused ?? "", /no schedule/);
});

test("every day is one calendar entry with no weekday, and named days are one entry each in week order", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  const plist = () => readFileSync(join(m.agents, "dev.otium.core-run.plist"), "utf8");
  await done(http, "set_schedule", { harness: "claude", days: ["sun", "sat", "fri", "thu", "wed", "tue", "mon"], time: "07:05" });
  assert.ok(!plist().includes("Weekday"), plist());
  await done(http, "set_schedule", { harness: "claude", days: ["fri", "mon"], time: "07:05" });
  assert.deepEqual([...plist().matchAll(/<key>Weekday<\/key><integer>(\d)<\/integer>/g)].map((x) => x[1]), ["1", "5"]);
});

test("the scheduled start brings the services up first, for a harness and for Hermes", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  const run = (wrapper: string) => execFileSync("/bin/bash", [wrapper], { env: { PATH: "/usr/bin:/bin", HOME: join(m.dir, "home"), AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64) }, stdio: "ignore" });
  const lines = () => m.harness().trim().split("\n");

  run((await done(http, "set_schedule", { harness: "claude", days: ["mon"], time: "22:30" }))["schedule"].wrapper);
  assert.equal(lines()[0], "launcher ensure");
  assert.match(lines()[1] as string, /^-p .*otium-run/);

  const hermes = (await done(http, "set_schedule", { harness: "hermes", days: ["mon"], time: "22:30", dry_run: false }))["schedule"];
  assert.equal(hermes.harness, "hermes");
  assert.equal(hermes.dryRun, false);
  const before = lines().length;
  run(hermes.wrapper);
  assert.deepEqual(lines().slice(before), ["launcher ensure", "launcher run live"]);
  assert.equal((await done(http, "get_schedule"))["schedule"].lastStart.ok, true);
});

test("a schedule makes its harness the one the service starts again, unless one is already picked", async (t) => {
  const m = machine(t);
  const { http, data } = await startCore(t, { env: m.env });
  const picked = () => {
    const settings = Settings.open(data);
    try {
      return settings.get("agent.start");
    } finally {
      settings.close();
    }
  };
  assert.equal(picked(), "none");
  await done(http, "set_schedule", { harness: "claude", days: ["mon"], time: "22:30" });
  assert.equal(picked(), "claude");
  await done(http, "set_schedule", { harness: "codex", days: ["mon"], time: "22:30" });
  assert.equal(picked(), "claude");
});

test("the run skill ends the session when no task waits instead of polling", () => {
  const skill = readFileSync(new URL("../hermes/skills/otium-run/SKILL.md", import.meta.url), "utf8");
  const none = /- \*\*No task\*\*:[\s\S]*?\n\n/.exec(skill)?.[0] ?? "";
  assert.match(none, /end your session/);
  assert.doesNotMatch(none, /`wait`|go on waiting|call `next_task` again/);
});
