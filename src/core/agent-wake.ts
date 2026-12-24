// Wakes the chosen agent when work waits that an agent could take and nobody is there to take
// it: a run is open, Autopilot is on or the user asked for an application by hand, no agent holds a lease and none
// has asked for a task for a while. Owns that
// decision, the quiet time after each attempt and its record, and the guard a manual start uses
// against a second agent; starting the process is schedule.ts's startAgent.
// Settings: see docs/reference.md.

import type { DatabaseSync } from "node:sqlite";

import { errorMessage } from "../util/error.ts";
import { Settings } from "../settings/store.ts";
import { isWorking } from "./autopilot-state.ts";
import { boardsOf, heldBack } from "./boards.ts";
import { transaction } from "./db.ts";
import { appendEvent } from "./events.ts";
import { environmentOf } from "../settings/environment.ts";
import { readClaimable } from "./portal-reads.ts";
import { latestRun } from "./runs.ts";
import type { SourcingPlaces } from "./sourcing.ts";
import { ASKED, AUTOPILOT, WORKED, type Lane } from "./sourcing-store.ts";
import { nextQueued } from "./tasks.ts";

/** The harness the user picked to start, by id: a registry harness with a run capability, or Hermes. */
export type AgentHarness = string;

/** What an agent is started for: a run that sends applications, one that stops before Submit, or only the tasks outside a run, Autopilot's and those the user asked for by hand. */
export type AgentMode = "live" | "dry" | "tasks";

/** Starts a harness headless with the environment the settings give. It rejects when the start fails; what it returns names the log. */
export type LaunchAgent = (harness: AgentHarness, mode: AgentMode, env: Record<string, string | undefined>) => void | { log: string } | Promise<void | { log: string }>;

/** What the core knows of its agents: when one last gave a command, and when this process began, which is when a restarted service starts counting a quiet agent. */
export interface AgentActivity {
  lastCall: Date | null;
  since: Date;
}

/** What the wake needs of the places: the activity it reads and the launcher it calls. */
export interface AgentPlaces {
  activity: AgentActivity;
  launch: LaunchAgent;
}

/** Failed starts in a row after which the user is told. */
const TOLD_AFTER = 3;
/** No cooldown is shorter, so that a bad setting cannot start an agent every second. */
const FLOOR_MS = 60_000;

export interface AgentSettings {
  harness: string;
  wakeMs: number;
  cooldownMs: number;
  env: Record<string, string | undefined>;
}

/**
 * The agent settings as the store holds them now. The environment is not consulted: the service
 * copies stored settings into it when it starts, so it would only echo an old value.
 */
export function agentSettings(places: SourcingPlaces): AgentSettings {
  const settings = Settings.open(places.dataDir);
  try {
    const minutes = (key: string): number => (Number.isFinite(Number(settings.get(key))) ? Number(settings.get(key)) : 0) * 60_000;
    return { harness: String(settings.get("agent.start")), wakeMs: minutes("agent.wake_minutes"), cooldownMs: Math.max(minutes("agent.cooldown_minutes"), FLOOR_MS), env: environmentOf(places, settings) };
  } finally {
    settings.close();
  }
}

const ago = (ms: number): string => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : `${Math.round(ms / 60_000)} minutes`);

/** When an agent was last started or failed to start, from the event log. */
function lastAttempt(db: DatabaseSync): number | null {
  const row = db.prepare("SELECT at FROM core_events WHERE kind IN ('agent_started', 'agent_start_failed') ORDER BY id DESC LIMIT 1").get() as { at: string } | undefined;
  return row ? Date.parse(row.at) : null;
}

/** Why a second agent should not be started now, or null: one was started inside the cooldown, or one asked for work inside the wake window. */
export function agentBusy(db: DatabaseSync, activity: AgentActivity, at: Date, s: AgentSettings): string | null {
  const started = lastAttempt(db);
  if (started !== null && at.getTime() - started < s.cooldownMs) return `An agent was started ${ago(at.getTime() - started)} ago; give it time, or start another anyway.`;
  if (activity.lastCall && at.getTime() - activity.lastCall.getTime() < Math.max(s.wakeMs, FLOOR_MS)) return `An agent asked for work ${ago(at.getTime() - activity.lastCall.getTime())} ago and may be working; start another anyway.`;
  return null;
}

function record(db: DatabaseSync, kind: string, harness: string, who: "pipeline", reason: string, to: string, at: Date): void {
  transaction(db, () => appendEvent(db, { subject: { kind: "harness", id: harness }, kind, who, reason, change: { from: null, to }, at: at.toISOString() }));
}

/** How many of the latest attempts failed, each recorded as an agent_started followed by an agent_start_failed; kept in the log so that a restart does not forget. */
function failedInARow(db: DatabaseSync): number {
  const kinds = (db.prepare("SELECT kind FROM core_events WHERE kind IN ('agent_started', 'agent_start_failed') ORDER BY id DESC LIMIT 20").all() as { kind: string }[]).map((r) => r.kind);
  let n = 0;
  while (kinds[2 * n] === "agent_start_failed" && kinds[2 * n + 1] === "agent_started") n++;
  return n;
}

/**
 * Whether an application asked for by hand should start an agent now: somebody just asked for it, so
 * it waits neither for the quiet time a run's agent gets nor for the cooldown of an agent that came
 * and went. An agent that called within the last minute takes it itself, and one that was started
 * and has not called yet gets the cooldown to do so.
 */
function askedNow(activity: AgentActivity, last: number | null, at: number, s: AgentSettings): boolean {
  const call = activity.lastCall?.getTime() ?? null;
  if (call !== null && at - call < FLOOR_MS) return false;
  return last === null || at - last >= s.cooldownMs || (call !== null && call >= last);
}

/** One look at the work that waits; starts the picked agent at most once per cooldown for a run or Autopilot. Reads the settings only once work waits. */
export function wakeAgent(db: DatabaseSync, places: SourcingPlaces, now: () => Date, agent: AgentPlaces): () => Promise<void> {
  return async () => {
    const latest = latestRun(db);
    const run = latest?.status === "running" && !latest.paused ? latest : null;
    const open = db.prepare(`SELECT 1 FROM core_tasks t JOIN ${WORKED} p ON p.run IS t.run AND p.job = t.job WHERE p.lane = ? AND t.state IN ('queued', 'held')`);
    const asked = open.get(ASKED) !== undefined;
    // Without a run the agent works what Autopilot has, under the same quiet time and cooldown.
    const batch: Lane | null = run?.id ?? (latest?.status !== "running" && isWorking(db) && open.get(AUTOPILOT) ? AUTOPILOT : null);
    if (batch === null && !asked) return;
    const number = run ? Number(run.id.slice(4)) : null;
    const { held } = db
      .prepare("SELECT (SELECT COUNT(*) FROM core_tasks WHERE (run IS NULL OR run = ?) AND state = 'held') + (SELECT COUNT(*) FROM core_portal_reads WHERE run = ? AND state = 'held') AS held")
      .get(number, number) as { held: number };
    if (held > 0) return;
    const s = agentSettings(places);
    const { harness } = s;
    if (!harness || harness === "none") return;
    const at = now();
    const last = lastAttempt(db);
    const quiet = agent.activity.lastCall ?? agent.activity.since;
    const forBatch = batch !== null && s.wakeMs > 0 && at.getTime() - quiet.getTime() >= s.wakeMs && (last === null || at.getTime() - last >= s.cooldownMs);
    const forAsked = asked && askedNow(agent.activity, last, at.getTime(), s);
    if (!forBatch && !forAsked) return;
    // Only now, when the rest holds, is the claim question asked: it reads the boards' limits.
    const back = heldBack(db, boardsOf(places), at.toISOString());
    const wanted = forAsked && nextQueued(db, ASKED, back, at.toISOString()) !== undefined;
    if (!wanted && !(forBatch && (nextQueued(db, batch, back, at.toISOString()) || (run && readClaimable(db, run.id))))) return;
    const mode: AgentMode = run ? (run.dryRun ? "dry" : "live") : "tasks";
    const why = wanted ? "an application you asked for was waiting and no agent was there" : `${run?.id ?? "Autopilot"} had work waiting and no agent asked for it for ${ago(s.wakeMs)}`;
    // The attempt is recorded first, so that a start that throws still waits out the cooldown.
    record(db, "agent_started", harness, "pipeline", why, `${harness} ${mode}`, at);
    try {
      await agent.launch(harness, mode, s.env);
    } catch (error) {
      record(db, "agent_start_failed", harness, "pipeline", errorMessage(error), `${harness} ${mode}`, at);
      if (failedInARow(db) === TOLD_AFTER) record(db, "agent_wont_start", harness, "pipeline", errorMessage(error), `${harness} ${mode}`, at);
    }
  };
}
