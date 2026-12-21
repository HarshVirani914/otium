// How much the agent may browse while it tailors one job: the browser proxy asks before it opens
// a page, and each one is noted as an event of the job. Owns the count and the refusal. It cannot
// see a page reached by clicking a link.

import type { DatabaseSync } from "node:sqlite";

import { opensAddress } from "../boards/guard.ts";
import type { Settings } from "../settings/store.ts";
import { appendEvent } from "./events.ts";

export interface ResearchBudget {
  pages: number;
  minutes: number;
}

/** The budget the settings hold. */
export const researchBudget = (settings: Settings): ResearchBudget => ({
  pages: settings.get("pipeline.research.pages") as number,
  minutes: settings.get("pipeline.research.minutes") as number,
});

/** Notes a page opened during a tailor task; returns the refusal once its budget is used, or null. */
export function researchPage(db: DatabaseSync, name: string, args: Record<string, unknown>, budget: ResearchBudget, at: string): string | null {
  if (!opensAddress(name, args)) return null;
  const held = db.prepare("SELECT number, job FROM core_tasks WHERE kind = 'tailor' AND state = 'held' ORDER BY number DESC LIMIT 1").get() as { number: number; job: number } | undefined;
  if (!held) return null;
  const jobId = `job-${held.job}`;
  const reason = `a page was opened for task-${held.number}`;
  const seen = db.prepare("SELECT at FROM core_events WHERE kind = 'research_page' AND reason = ? ORDER BY at").all(reason) as { at: string }[];
  const minutes = seen[0] ? (Date.parse(at) - Date.parse(seen[0].at)) / 60_000 : 0;
  if (seen.length >= budget.pages || minutes >= budget.minutes) {
    return `Refused by the autopilot: the research budget for ${jobId} is used up (${seen.length} pages in ${Math.floor(minutes)} minutes). Open no more pages: keep what you read with record_company_brief, or record none, and build the application.`;
  }
  appendEvent(db, { subject: { kind: "job", id: jobId }, kind: "research_page", who: "pipeline", reason, change: { from: null, to: String(seen.length + 1) }, at });
  return null;
}
