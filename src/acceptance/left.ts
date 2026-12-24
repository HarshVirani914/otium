// Says whether the acceptance stack still has work: "task" when one waits for an agent, "working"
// while Otium itself reads a source or prepares a job, "none" when nothing is left. The launcher
// asks it between two starts of the agent. Reads only.

import { autopilotOf, underWay } from "../core/autopilot-state.ts";
import { openCoreDatabase } from "../core/db.ts";
import { entryOf, portalEntry, sourceState } from "../core/source-state.ts";
import { boardsOf, jobsHeldByBoards } from "../core/boards.ts";
import { configuredSources } from "../search/sources.ts";

export type Left = "task" | "working" | "none";

/** What is left to do in a user data directory where Autopilot is on. */
export function whatIsLeft(dataDir: string, sessionsPath: string, stateDb: string, now: Date): Left {
  const db = openCoreDatabase(dataDir);
  try {
    if (!autopilotOf(db).on) return "none";
    const places = { dataDir, env: process.env, sessionsPath, stateDb };
    const waiting = new Set(jobsHeldByBoards(db, boardsOf(places), now.toISOString()).map((w) => w.jobId));
    const open = underWay(db).filter((t) => !t.stuck && !waiting.has(t.job));
    const configured = configuredSources(db, places, now);
    const unread = (e: Parameters<typeof sourceState>[1]): boolean => {
      const s = sourceState(db, e, configured);
      return s.state === "on" && s.lastReadAt === null;
    };
    const queued = db.prepare("SELECT job FROM core_tasks WHERE state = 'queued'").all() as { job: number }[];
    if (queued.some((t) => !waiting.has(`job-${t.job}`)) || configured.portals.some((site) => unread(portalEntry(site)))) return "task";
    return open.length > 0 || configured.sources.some((s) => unread(entryOf(s))) ? "working" : "none";
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const dataDir = process.env["AUTOPILOT_DATA"];
  if (!dataDir) throw new Error("AUTOPILOT_DATA names the acceptance stack's user data directory.");
  process.stdout.write(whatIsLeft(dataDir, process.env["AUTOPILOT_BOARD_SESSIONS"] ?? "", process.env["AUTOPILOT_STATE_DB"] ?? "", new Date()));
}
