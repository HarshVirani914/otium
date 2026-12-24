// The schedule of the core, a launchd job that starts Otium, and the start of a harness headless.
// launchctl, the launcher, the launch agents folder and the harnesses are stand-ins, so nothing
// of the user's real launch agents, services or harnesses is touched.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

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
    AUTOPILOT_LAUNCHER: script("launcher", `echo "launcher $*" >> "${harnessLog}"\nif [ "$(cat "${mode}")" = "1" ]; then exit 3; fi`),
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

const weekly = { days: ["mon"], time: "22:30" };

test("the schedule is set, shown and removed, and the old nightly job is taken away", async (t) => {
  const m = machine(t);
  const { http, cli } = await startCore(t, { env: m.env });
  assert.equal((await done(http, "get_schedule"))["schedule"], null);

  await done(cli, "set_schedule", { days: ["mon", "wed"], time: "22:30" });
  const shown = (await done(http, "get_schedule"))["schedule"];
  assert.deepEqual([shown.days, shown.time, shown.outdated, shown.lastStart], [["mon", "wed"], "22:30", false, null]);
  const plist = readFileSync(join(m.agents, "dev.otium.core-run.plist"), "utf8");
  assert.match(plist, /<key>Weekday<\/key><integer>1<\/integer><key>Hour<\/key><integer>22<\/integer><key>Minute<\/key><integer>30<\/integer>/);
  assert.match(plist, /<key>Weekday<\/key><integer>3<\/integer>/);
  assert.ok(!plist.includes("pipeline-token") || !/Bearer|[0-9a-f]{40}/.test(plist));
  assert.ok(m.calls().some((c) => c.startsWith("bootstrap gui/") && c.endsWith("dev.otium.core-run.plist")), m.calls().join("\n"));

  await done(http, "set_schedule", { days: ["sat"], time: "07:05" });
  const changed = (await done(http, "get_schedule"))["schedule"];
  assert.deepEqual([changed.days, changed.time], [["sat"], "07:05"]);

  await done(cli, "remove_schedule");
  assert.equal((await done(http, "get_schedule"))["schedule"], null);
  assert.ok(!existsSync(join(m.agents, "dev.otium.core-run.plist")));
  assert.ok(!existsSync(join(m.agents, "dev.otium.nightly.plist")), "the old job would start what no longer exists");
  assert.ok(m.calls().some((c) => c.startsWith("bootout gui/") && c.endsWith("/dev.otium.nightly")), m.calls().join("\n"));
});

test("what launchd starts is Otium and no agent, and a failed start is shown with its log", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  const { wrapper } = (await done(http, "set_schedule", weekly))["schedule"];
  const start = () => {
    try {
      execFileSync("/bin/bash", [wrapper], { env: { PATH: "/usr/bin:/bin", HOME: join(m.dir, "home") } });
    } catch {
      // The failed start is what the next check looks at.
    }
  };
  start();
  assert.equal(m.harness(), "launcher ensure\n");
  assert.equal((await done(http, "get_schedule"))["schedule"].lastStart.ok, true);

  m.fail(true);
  start();
  const bad = (await done(http, "get_schedule"))["schedule"].lastStart;
  assert.deepEqual([bad.ok, bad.exit], [false, 3]);
});

test("a schedule of an earlier version, which started an agent for a run, is shown as outdated until it is set again", async (t) => {
  const m = machine(t);
  const { http, data } = await startCore(t, { env: m.env });
  await done(http, "set_schedule", weekly);
  const plist = join(m.agents, "dev.otium.core-run.plist");
  const old = join(data, ".schedule", "run-claude.sh");
  writeFileSync(old, "#!/bin/bash\n");
  writeFileSync(plist, readFileSync(plist, "utf8").replace("start-otium.sh", "run-claude.sh"));
  assert.equal((await done(http, "get_schedule"))["schedule"].outdated, true);
  await done(http, "set_schedule", weekly);
  assert.equal((await done(http, "get_schedule"))["schedule"].outdated, false);
  assert.ok(!existsSync(old), "its script is gone");
});

test("a time or a day that does not exist is refused and nothing is written", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  for (const input of [{ days: ["mon"], time: "25:00" }, { days: ["someday"], time: "22:30" }, { days: [], time: "22:30" }, { harness: "claude", ...weekly }]) {
    assert.notEqual((await http.give("set_schedule", input)).refused, null, JSON.stringify(input));
  }
  assert.ok(!existsSync(join(m.agents, "dev.otium.core-run.plist")));
  assert.deepEqual(m.calls(), []);
});

test("an agent is started now in the background, asked to work what waits with no model chosen, and an unknown harness is refused", async (t) => {
  const m = machine(t);
  const { http, mcp } = await startCore(t, { env: m.env });
  const started = await done(http, "start_agent", { harness: "claude" });
  assert.equal(started["harness"], "claude");
  for (let i = 0; i < 100 && m.harness() === ""; i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(m.harness(), /-p .*Use the otium-run skill\. Work the tasks next_task hands you/);
  assert.ok(!/--model|-m /.test(m.harness()), m.harness());
  assert.ok(existsSync(started["log"]));

  await done(http, "start_agent", { harness: "codex", force: true });
  for (let i = 0; i < 100 && !m.harness().includes("codex"); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(m.harness(), /codex exec .*Work the tasks/);
  assert.equal((await mcp.give("start_agent", { harness: "claude" })).refused !== null, true, "an agent may not start agents");
  assert.equal((await http.give("start_agent", { harness: "nobody" })).refused !== null, true);
});

test("an agent started by hand or by the service has its own worker id and leaves the schedule alone", async (t) => {
  const m = machine(t);
  const { http } = await startCore(t, { env: m.env });
  await done(http, "set_schedule", weekly);
  const before = (await done(http, "get_schedule"))["schedule"];
  const text = readFileSync(before.wrapper, "utf8");
  await done(http, "start_agent", { harness: "claude", force: true });
  for (let i = 0; i < 100 && m.harness() === ""; i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(m.harness(), /Your worker id is auto-[0-9a-f]{6}: pass it as worker on every task command/);
  const after = (await done(http, "get_schedule"))["schedule"];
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
  await done(http, "set_schedule", { days: ["sun", "sat", "fri", "thu", "wed", "tue", "mon"], time: "07:05" });
  assert.ok(!plist().includes("Weekday"), plist());
  await done(http, "set_schedule", { days: ["fri", "mon"], time: "07:05" });
  assert.deepEqual([...plist().matchAll(/<key>Weekday<\/key><integer>(\d)<\/integer>/g)].map((x) => x[1]), ["1", "5"]);
});

test("the run skill ends the session when no task waits instead of polling", () => {
  const skill = readFileSync(new URL("../hermes/skills/otium-run/SKILL.md", import.meta.url), "utf8");
  const none = /- \*\*No task\*\*:[\s\S]*?\n\n/.exec(skill)?.[0] ?? "";
  assert.match(none, /end your session/);
  assert.doesNotMatch(none, /`wait`|go on waiting|call `next_task` again/);
});
