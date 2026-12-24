// Switching Autopilot: on, off, practice, a round now, and its wait for the model. Owns what each
// change does to the applications in hand and its record in the event log; the readings are
// autopilot-state.ts's and taking new jobs is autopilot.ts's.

import { autopilotOf, keepAutopilot, takenJobs, type Autopilot } from "./autopilot-state.ts";
import type { Change } from "./change.ts";
import { appendEvent } from "./events.ts";
import { renewAutopilotTasks, syncTask, takeBackAutopilotTasks } from "./tasks.ts";

function record(c: Change, kind: string, from: string | null, to: string): void {
  appendEvent(c.db, { subject: { kind: "autopilot", id: "autopilot" }, kind, who: c.who, reason: c.reason, change: { from, to }, at: c.at });
}

const named = (a: Pick<Autopilot, "on" | "practice">): string => (a.on ? (a.practice ? "practice" : "on") : "off");

/**
 * Switches Autopilot, or between practice and real applications. Either way the applications in
 * hand are taken back from their agents, except one whose Submit was clicked, which is finished:
 * what was started in one mode is never ended in the other.
 */
export function switchAutopilot(c: Change, to: { on?: boolean | undefined; practice?: boolean | undefined }): void {
  const before = autopilotOf(c.db);
  const after: Autopilot = {
    ...before,
    on: to.on ?? before.on,
    practice: to.practice ?? before.practice,
    answeredAt: before.answeredAt ?? (to.on === undefined ? null : c.at),
    changedAt: c.at,
    ...(to.on === false && { nowSince: null, paused: null, lacking: null }),
  };
  keepAutopilot(c.db, after);
  if (named(before) !== named(after) || before.practice !== after.practice) record(c, "autopilot_switched", named(before), named(after));
  if (to.on === false || before.practice !== after.practice) takeBackAutopilotTasks(c, to.on === false ? "Autopilot was switched off" : `practice was switched ${after.practice ? "on" : "off"}`);
  // A job rehearsed in practice has an application to make once it counts.
  if (before.practice !== after.practice) for (const t of takenJobs(c.db)) if (t.state === "staged") syncTask(c, t.job);
}

/** Starts a round that works as if the switch were on until nothing is left or the daily number is reached. */
export function startRound(c: Change): void {
  const a = autopilotOf(c.db);
  keepAutopilot(c.db, { ...a, nowSince: c.at, changedAt: c.at });
  record(c, "autopilot_round_started", null, "now");
}

/** Ends the round; the switch stays as it is. */
export function endRound(c: Change): void {
  keepAutopilot(c.db, { ...autopilotOf(c.db), nowSince: null });
  record(c, "autopilot_round_ended", "now", "ended");
}

/** Lets Autopilot wait for the model, for the reason given. */
export function pauseAutopilot(c: Change): void {
  keepAutopilot(c.db, { ...autopilotOf(c.db), paused: c.reason });
  record(c, "autopilot_paused", null, "paused");
}

/** Lets it go on; nobody's lease runs out for the wait. */
export function resumeAutopilot(c: Change): void {
  keepAutopilot(c.db, { ...autopilotOf(c.db), paused: null });
  record(c, "autopilot_resumed", "paused", "working");
  renewAutopilotTasks(c);
}

/** Records what tailoring or applying lacks, or that nothing is lacking any more. */
export function setLacking(c: Change, lacking: string | null): void {
  const a = autopilotOf(c.db);
  if (a.lacking === lacking) return;
  keepAutopilot(c.db, { ...a, lacking });
  record({ ...c, reason: lacking ?? "nothing is missing any more" }, "autopilot_lacks", a.lacking === null ? null : "lacking", lacking === null ? "ready" : "lacking");
}
