// The service starts the agent the user picked when a run has work waiting and no agent has
// asked for it: not while a lease is held, not twice inside the cooldown, not when the setting
// is 0 or the run is paused.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { ModelWatch } from "../src/core/core.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { eventsOf } from "../src/core/events.ts";
import { tailoringCore, type TaskKit } from "./core-tasks-kit.ts";

type Launch = [string, boolean];

async function wakeKit(t: Parameters<typeof tailoringCore>[0], extra: { env?: Record<string, string>; model?: ModelWatch } = {}): Promise<{ kit: TaskKit; launched: Launch[] }> {
  const launched: Launch[] = [];
  const kit = await tailoringCore(t, { env: { AUTOPILOT_AGENT_START: "claude", ...extra.env }, model: extra.model, launchAgent: (harness, dryRun) => void launched.push([harness, dryRun]) });
  return { kit, launched };
}

/** Lets the orchestrator look at the run a few times. */
async function looks(kit: TaskKit): Promise<void> {
  const halt = kit.orchestrate();
  await sleep(250);
  await halt();
}

/** The agent_started events; no tool lists a harness's events, so the test reads the log. */
function started(kit: TaskKit) {
  const db = openCoreDatabase(kit.data);
  try {
    return eventsOf(db, { kind: "harness", id: "claude" }).filter((e) => e.kind === "agent_started");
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
  assert.deepEqual(launched, [["claude", false]]);
  const [event] = started(kit);
  assert.equal(event?.who, "pipeline");
  assert.equal(event?.change.to, "claude live");
  kit.pass(5);
  await looks(kit);
  assert.equal(launched.length, 1, "inside the cooldown");
  kit.pass(6);
  await looks(kit);
  assert.equal(launched.length, 2, "after the cooldown");
});

test("no agent is started while a lease is held, and an agent that asks for tasks keeps the quiet", async (t) => {
  const { kit, launched } = await wakeKit(t);
  const task = (await kit.give("next_task"))["task"];
  assert.ok(task);
  kit.pass(5);
  await looks(kit);
  assert.deepEqual(launched, [], "a lease is held");
  await kit.give("report_task", { task_id: task.id, outcome: "failed", reason: "x" });
  kit.pass(2);
  await looks(kit);
  assert.deepEqual(launched, [], "an agent called two minutes ago");
});

test("nothing is started when the setting is 0, no agent is picked or the run is paused", async (t) => {
  const off = await wakeKit(t, { env: { AUTOPILOT_AGENT_WAKE_MINUTES: "0" } });
  off.kit.pass(30);
  await looks(off.kit);
  assert.deepEqual(off.launched, []);

  const none = await wakeKit(t, { env: { AUTOPILOT_AGENT_START: "none" } });
  none.kit.pass(30);
  await looks(none.kit);
  assert.deepEqual(none.launched, []);

  let state: ReturnType<ModelWatch["state"]> = "down";
  const paused = await wakeKit(t, { model: { state: () => state, error: () => "connection refused", check: async () => undefined } });
  paused.kit.pass(30);
  await looks(paused.kit);
  assert.equal((await paused.kit.give("get_status"))["run"].paused, "the model is unreachable: connection refused");
  assert.deepEqual(paused.launched, []);
  state = "up";
});
