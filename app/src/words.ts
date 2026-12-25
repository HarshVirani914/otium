// What the menu bar and the question before quitting say.

import type { KeeperState } from "./keeper.ts";

/** What the app reads of the service's Autopilot state (get_autopilot). */
export interface AutopilotNow {
  on: boolean;
  practice: boolean;
  waits: string | null;
  daily: { limit: number; sent: number };
  agents: unknown[];
}

type Phase = KeeperState["phase"];

/** The number beside the sun: what went out in the last 24 hours, only while Autopilot sends. */
export const barTitle = (phase: Phase, a: AutopilotNow | null): string => (phase === "running" && a?.on && !a.practice ? String(a.daily.sent) : "");

const PHASES: Record<Phase, string> = {
  starting: "Otium is starting.",
  running: "Otium is running.",
  stopping: "Otium is stopping.",
  stopped: "Otium is stopped.",
  failed: "Otium needs a look: it could not go on.",
};

/** The same and more in words, for the pointer and for a screen reader. */
export function barWords(phase: Phase, a: AutopilotNow | null, waiting: number): string {
  if (phase !== "running" || a === null) return PHASES[phase];
  const doing = !a.on
    ? "Autopilot is off."
    : a.waits
      ? `Autopilot waits: ${a.waits.replace(/\.$/, "")}.`
      : a.practice
        ? "Autopilot practises, nothing is sent."
        : `Autopilot is on. ${a.daily.sent} of ${a.daily.limit} sent.`;
  return waiting === 0 ? doing : `${doing} ${waiting === 1 ? "One job needs you." : `${waiting} jobs need you.`}`;
}

/** What stopping the services would end, or null when it ends nothing. */
export function quitQuestion(phase: Phase, a: AutopilotNow | null): string | null {
  if (phase !== "running") return null;
  if (a === null) return "Otium does not answer, so the app cannot tell whether it is working on a job.";
  if (a.agents.length > 0) return "Otium is working on a job right now. Stopping cuts it off.";
  return a.on ? "Autopilot is on. It finds jobs and applies only while Otium runs." : null;
}
