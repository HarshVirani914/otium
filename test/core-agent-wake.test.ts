// The service starts the agent the user picked when a run has work waiting that an agent could
// take and none has asked for it. Each test plays the clock and the agents, with a fake launcher.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { AgentMode } from "../src/core/agent-wake.ts";
import type { CoreNotice, ModelWatch } from "../src/core/core.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { eventsOf } from "../src/core/events.ts";
import { setSetting } from "./core-apply-kit.ts";
import { tailoringCore, type TaskKit } from "./core-tasks-kit.ts";

type Launch = [string, AgentMode];

async function wakeKit(t: Parameters<typeof tailoringCore>[0], extra: { model?: ModelWatch; launch?: () => void; set?: Record<string, unknown> } = {}): Promise<{ kit: TaskKit; launched: Launch[]; told: CoreNotice[] }> {
  const launched: Launch[] = [];
  const told: CoreNotice[] = [];
  const kit = await tailoringCore(t, {
    model: extra.model,
    notify: (n) => void told.push(n),
    launchAgent: (harness, mode) => {
      launched.push([harness, mode]);
      extra.launch?.();
    },
  });
  // The service copies stored settings into its environment at start; the live store must still win.
  kit.env["AUTOPILOT_AGENT_START"] = "none";
  for (const [key, value] of Object.entries({ "agent.start": "claude", ...extra.set })) setSetting(kit.data, key, value);
  return { kit, launched, told };
}

/** Lets the orchestrator look at the run a few times. */
async function looks(kit: TaskKit): Promise<void> {
  const halt = kit.orchestrate();
  await sleep(250);
  await halt();
}

/** The events about the agents the service started or failed to start; no tool lists a harness's events, so the test reads the log. */
function attempts(kit: TaskKit, kind = "agent_started") {
  const db = openCoreDatabase(kit.data);
  try {
    return eventsOf(db, { kind: "harness", id: "claude" }).filter((e) => e.kind === kind);
  } finally {
    db.close();
  }
}

test("an agent is started once when a task waits with no lease, and again only after the cooldown", async (t) => {
  const { kit, launched } = await wakeKit(t);
  kit.pass(2);
  await looks(kit);
  assert.deepEqual(launched, [], "an agent asked recently enough");
  kit.pass(2);
  await looks(kit);
  assert.deepEqual(launched, [["claude", "live"]]);
  const [event] = attempts(kit);
  assert.equal(event?.who, "pipeline");
  assert.equal(event?.change.to, "claude live");
  kit.pass(5);
  await looks(kit);
  assert.equal(launched.length, 1, "inside the cooldown");
  kit.pass(6);
  await looks(kit);
  assert.equal(launched.length, 2, "after the cooldown");
});

test("a dry run is started dry", async (t) => {
  const { kit, launched } = await wakeKit(t);
  await kit.give("stop_run");
  await kit.give("close_run");
  await kit.give("start_run", { dry_run: true });
  await kit.sourced();
  kit.pass(4);
  await looks(kit);
  assert.deepEqual(launched, [["claude", "dry"]]);
});

test("no agent is started while a lease is held; it is once the lease is given up", async (t) => {
  const { kit, launched } = await wakeKit(t);
  const task = (await kit.give("next_task"))["task"];
  kit.pass(5);
  await looks(kit);
  assert.deepEqual(launched, [], "a lease is held");
  await kit.give("report_task", { task_id: task.id, outcome: "failed", reason: "x" });
  kit.pass(5);
  await looks(kit);
  assert.equal(launched.length, 1, "the other job still waits");
});

test("nothing is started when no task waits", async (t) => {
  const { kit, launched } = await wakeKit(t);
  const jobs = (await kit.give("get_board"))["stages"].flatMap((s: any) => s.jobs).map((j: any) => j.id);
  for (const id of new Set(jobs)) await kit.give("skip_job", { job_id: id }, "dashboard");
  kit.pass(30);
  await looks(kit);
  assert.deepEqual(launched, []);
});

test("an agent that called inside the window keeps the quiet, one that stopped asking does not", async (t) => {
  const { kit, launched } = await wakeKit(t);
  kit.pass(2);
  await kit.give("get_board");
  kit.pass(2);
  await looks(kit);
  assert.deepEqual(launched, [], "it called two minutes ago");
  kit.pass(2);
  await looks(kit);
  assert.equal(launched.length, 1);
});

test("the setting is read live: a change after the core is open, and 0 or no agent, are obeyed", async (t) => {
  const none = await wakeKit(t, { set: { "agent.start": "none" } });
  none.kit.pass(30);
  await looks(none.kit);
  assert.deepEqual(none.launched, [], "no agent is picked");
  setSetting(none.kit.data, "agent.start", "codex");
  await looks(none.kit);
  assert.deepEqual(none.launched, [["codex", "live"]], "the pick made after the core opened counts");

  const off = await wakeKit(t, { set: { "agent.wake_minutes": 0 } });
  off.kit.pass(30);
  await looks(off.kit);
  assert.deepEqual(off.launched, [], "0 turns it off");
  setSetting(off.kit.data, "agent.wake_minutes", 1);
  await looks(off.kit);
  assert.equal(off.launched.length, 1, "1 minute turns it on again");
});

test("nothing is started while the run is paused", async (t) => {
  const model: ModelWatch = { state: () => "down", error: () => "connection refused", check: async () => undefined };
  const { kit, launched } = await wakeKit(t, { model });
  kit.pass(30);
  await looks(kit);
  assert.equal((await kit.give("get_status"))["run"].paused, "the model is unreachable: connection refused");
  assert.deepEqual(launched, []);
});

test("queued tasks no agent could take now do not start one", async (t) => {
  const { kit, launched } = await wakeKit(t);
  // A posting read over six hours ago must be checked as open first, which the agent's tailoring task does not do.
  kit.pass(7 * 60);
  await looks(kit);
  assert.deepEqual(launched, [], "nothing could be claimed");
  assert.equal((await kit.give("next_task", {}, "agent:probe"))["task"], null);
});

test("a launcher that fails is tried once per cooldown, then told to the user", async (t) => {
  const { kit, launched, told } = await wakeKit(t, {
    launch: () => {
      throw new Error("claude is not found on this computer");
    },
  });
  kit.pass(4);
  await looks(kit);
  await looks(kit);
  assert.equal(launched.length, 1, "a failed start waits out the cooldown too");
  assert.equal(attempts(kit, "agent_start_failed").length, 1);
  assert.deepEqual(told, []);
  for (let i = 0; i < 2; i++) {
    kit.pass(11);
    await looks(kit);
  }
  assert.equal(launched.length, 3);
  assert.deepEqual((told as CoreNotice[]).map((n) => n.kind), ["agent_wont_start"]);
});

test("a cooldown below a minute is held to a minute", async (t) => {
  const { kit, launched } = await wakeKit(t);
  kit.env["AUTOPILOT_AGENT_COOLDOWN_MINUTES"] = "0";
  kit.pass(4);
  await looks(kit);
  await looks(kit);
  await looks(kit);
  assert.equal(launched.length, 1);
});

test("a second agent is refused inside the cooldown or while another asks for work, unless forced; the board says when one last asked", async (t) => {
  const { kit } = await wakeKit(t);
  assert.equal((await kit.give("get_board"))["lastAgentCall"] !== null, true, "the call just made");
  await assert.rejects(kit.give("start_agent", { harness: "claude" }, "dashboard"), /asked for work .* ago/);
  kit.pass(4);
  const started = await kit.give("start_agent", { harness: "claude" }, "dashboard");
  assert.equal(started["harness"], "claude");
  await assert.rejects(kit.give("start_agent", { harness: "claude" }, "dashboard"), /started .* ago/);
  assert.equal((await kit.give("start_agent", { harness: "claude", force: true }, "dashboard"))["harness"], "claude");
});
