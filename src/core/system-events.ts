// What happened to Otium itself rather than to a run or a job: orchestrator loops that failed and
// the service starting and stopping. Owns writing those events, holding back a loop that fails
// over and over, and reading the newest back. Health checks write their own (preflight/health.ts).

import type { DatabaseSync } from "node:sqlite";

import { transaction } from "./db.ts";
import { appendEvent, eventShape, type Event } from "./events.ts";

/** How often one failing loop may write an event; the failures in between are counted into the next. */
const LOOP_EVENT_EVERY_MS = 60_000;

/**
 * Returns what a loop calls when its work throws. The first failure is written at once; later
 * ones within a minute are counted, and the next event after the minute carries the count, so a
 * loop failing every second writes one event a minute.
 */
export function loopErrors(db: DatabaseSync, now: () => Date): (loop: string, message: string) => void {
  const held = new Map<string, { last: number; count: number }>();
  return (loop, message) => {
    const at = now();
    const seen = held.get(loop);
    const count = (seen?.count ?? 0) + 1;
    if (seen && at.getTime() - seen.last < LOOP_EVENT_EVERY_MS) {
      held.set(loop, { last: seen.last, count });
      return;
    }
    held.set(loop, { last: at.getTime(), count: 0 });
    try {
      transaction(db, () =>
        appendEvent(db, { subject: { kind: "system", id: `loop:${loop}` }, kind: "loop_error", who: "pipeline", reason: message, change: { from: null, to: `${count} failure${count === 1 ? "" : "s"}` }, at: at.toISOString() }),
      );
    } catch (error) {
      // A database that cannot be written is the likeliest cause of the failure itself.
      console.error(`orchestrator: the failure of ${loop} could not be recorded: ${String(error)}`);
    }
  };
}

/** Records that the service started or stopped; a start after a start with no stop between records that the last one ended unseen (a crash or a kill). */
export function recordService(db: DatabaseSync, kind: "service_started" | "service_stopped", reason: string, at: Date): void {
  transaction(db, () => {
    const last = db.prepare("SELECT kind FROM core_events WHERE subject_kind = 'system' AND subject_id = 'service' ORDER BY id DESC LIMIT 1").get() as { kind: string } | undefined;
    const iso = at.toISOString();
    if (kind === "service_started" && last?.kind === "service_started") {
      appendEvent(db, { subject: { kind: "system", id: "service" }, kind: "service_ended_unseen", who: "pipeline", reason: "The service stopped without saying so: it crashed or was killed.", change: { from: "running", to: "ended" }, at: iso });
    }
    appendEvent(db, { subject: { kind: "system", id: "service" }, kind, who: "pipeline", reason, change: { from: kind === "service_started" ? "ended" : "running", to: kind === "service_started" ? "running" : "ended" }, at: iso });
  });
}

/** The newest events about Otium itself, health checks left out (health reads those), newest first. */
export function systemEvents(db: DatabaseSync, limit: number): Event[] {
  const rows = db.prepare("SELECT * FROM core_events WHERE subject_kind = 'system' AND kind <> 'system_health' ORDER BY id DESC LIMIT ?").all(limit) as Record<string, string>[];
  return rows.map((r) => eventShape.parse({ subject: { kind: r["subject_kind"], id: r["subject_id"] }, kind: r["kind"], who: r["who"], reason: r["reason"], change: JSON.parse(r["change"] as string), at: r["at"] }));
}
