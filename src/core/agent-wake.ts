// Wakes the chosen agent when work waits and nobody is there to take it: a run is open, a task is
// queued, no agent holds a lease and none has asked for a task for a while. Owns that decision,
// the quiet time after it and its record; starting the process is schedule.ts's startAgent.
// Settings: see docs/reference.md.

import type { DatabaseSync } from "node:sqlite";

import { Settings } from "../settings/store.ts";
import { appendEvent } from "./events.ts";
import { transaction } from "./db.ts";
import { environmentOf } from "./preflight/preflight.ts";
import { latestRun } from "./runs.ts";
import type { SourcingPlaces } from "./sourcing.ts";

export type AgentHarness = "claude" | "codex" | "hermes";

/** Starts a harness headless with the environment the settings give; the default is schedule.ts's startAgent. */
export type LaunchAgent = (harness: AgentHarness, dryRun: boolean, env: Record<string, string | undefined>) => void;

/** When an agent last gave the core a command, kept in memory: a restart gives the agent a fresh grace period. */
export interface AgentActivity {
  lastCall: Date;
}

const minutes = (n: number): number => (Number.isFinite(n) ? n : 0) * 60_000;

/** One look at the open run; starts the picked agent at most once per cooldown. Reads the settings only once work waits. */
export function wakeAgent(db: DatabaseSync, places: SourcingPlaces, now: () => Date, activity: AgentActivity, launch: LaunchAgent): () => Promise<void> {
  return async () => {
    const run = latestRun(db);
    if (run?.status !== "running" || run.paused) return;
    const number = Number(run.id.slice(4));
    const count = (table: string, state: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE state = ?`).get(state) as { n: number }).n;
    const queued = (db.prepare("SELECT COUNT(*) AS n FROM core_tasks WHERE run = ? AND state = 'queued'").get(number) as { n: number }).n + (db.prepare("SELECT COUNT(*) AS n FROM core_portal_reads WHERE run = ? AND state = 'queued'").get(number) as { n: number }).n;
    if (queued === 0 || count("core_tasks", "held") + count("core_portal_reads", "held") > 0) return;
    const settings = Settings.open(places.dataDir);
    let harness: unknown;
    let wake: number;
    let cooldown: number;
    let env: Record<string, string | undefined>;
    try {
      env = environmentOf(places, settings);
      // A variable the process sets wins over the stored setting, as everywhere.
      const given = (key: string, name: string): unknown => env[name] || settings.get(key);
      harness = given("agent.start", "AUTOPILOT_AGENT_START");
      wake = minutes(Number(given("agent.wake_minutes", "AUTOPILOT_AGENT_WAKE_MINUTES")));
      cooldown = minutes(Number(given("agent.cooldown_minutes", "AUTOPILOT_AGENT_COOLDOWN_MINUTES")));
    } finally {
      settings.close();
    }
    if (wake === 0 || (harness !== "claude" && harness !== "codex" && harness !== "hermes")) return;
    const at = now();
    if (at.getTime() - activity.lastCall.getTime() < wake) return;
    const last = db.prepare("SELECT at FROM core_events WHERE kind = 'agent_started' ORDER BY id DESC LIMIT 1").get() as { at: string } | undefined;
    if (last && at.getTime() - Date.parse(last.at) < cooldown) return;
    launch(harness, run.dryRun, env);
    transaction(db, () =>
      appendEvent(db, {
        subject: { kind: "harness", id: harness },
        kind: "agent_started",
        who: "pipeline",
        reason: `${run.id} had work waiting and no agent asked for it for ${wake / 60_000} minutes`,
        change: { from: null, to: `${harness} ${run.dryRun ? "dry" : "live"}` },
        at: at.toISOString(),
      }),
    );
  };
}
