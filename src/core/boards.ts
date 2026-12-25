// The job boards' caps and stops as the core's tasks meet them: which boards hold back a
// route or an application just now, which jobs wait for that and why, counting one action, and
// stopping a board that blocked an agent. Owns asking the counters; the caps and the pacing are
// theirs.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { loadPipelineConfig, SITES, type PipelineConfig, type Site, type WarningKind } from "../pacing/config.ts";
import { PacingError, PERIOD_MS, SiteLimits, type SiteView } from "../pacing/limits.ts";
import { offWords } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";
import { portalsDue } from "../search/portals.ts";
import { askedUnderWay } from "../applying/asked.ts";
import { isWorking, underWay, waitsFor } from "./autopilot-state.ts";
import type { Places } from "./command.ts";
import { Refusal } from "./refusal.ts";
import { WORKED } from "./lanes.ts";
import { readingPortal } from "./portal-reads.ts";
import { heldNow, type Held } from "./tasks.ts";

export interface Boards {
  pacing: PipelineConfig;
  stateDb: string;
}

/** Reads the caps and where they are counted. */
export function boardsOf(places: Places): Boards {
  const settings = Settings.open(places.dataDir);
  try {
    return { pacing: loadPipelineConfig(settings), stateDb: places.stateDb };
  } finally {
    settings.close();
  }
}

function withLimits<T>(boards: Boards, at: string, work: (limits: SiteLimits) => T): T {
  const limits = new SiteLimits(boards.stateDb, () => new Date(at));
  try {
    return work(limits);
  } catch (error) {
    if (error instanceof PacingError) throw new Refusal(error.message);
    throw error;
  } finally {
    limits.close();
  }
}

/** Counts a page view or an application on a board; refused when it is stopped, capped or too soon. */
export const useBoard = (boards: Boards, at: string, site: Site, action: "view" | "apply"): void =>
  void withLimits(boards, at, (limits) => limits.use(boards.pacing, site, action));

/** Leaves a board alone for 24 hours. */
export const stopBoard = (boards: Boards, at: string, site: Site, kind: WarningKind, detail: string): void =>
  void withLimits(boards, at, (limits) => limits.report(boards.pacing, site, kind, detail));

/** What holds tasks back just now: the boards that are stopped, those that take no more applications, and why Autopilot waits. */
export function heldBack(db: DatabaseSync, boards: Boards, at: string): Held {
  return withLimits(boards, at, (limits) => {
    const views = SITES.map((site) => limits.view(boards.pacing, site));
    return {
      stopped: views.filter((v) => v.stopped).map((v) => v.site),
      full: views.filter((v) => v.stopped || (v.applications.remaining !== null && v.applications.remaining <= 0)).map((v) => v.site),
      asked: boards.pacing.parts.apply ? null : offWords("apply").what,
      autopilot: waitsFor(db, boards.pacing, at),
    };
  });
}

export const waitingJobShape = z.strictObject({ jobId: z.string(), why: z.string() });

const stoppedWhy = ({ site, stopped }: SiteView): string => `${site} is stopped until ${new Date(Date.parse(stopped!.at) + PERIOD_MS).toISOString()} (${stopped!.kind}: ${stopped!.detail})`;

const fullWhy = ({ site, applications }: SiteView): string =>
  applications.freeAt ? `${site} takes no more applications until ${applications.freeAt} (${applications.used} of ${applications.cap} in 24 hours)` : `${site} takes no applications: its cap is ${applications.cap}`;

/** The jobs of Autopilot and those asked for by hand whose next task a board's stop or cap holds back, with why and until when. */
export function jobsHeldByBoards(db: DatabaseSync, boards: Boards, at: string): z.infer<typeof waitingJobShape>[] {
  const queued = db
    .prepare(
      `SELECT t.job, t.kind, CASE t.kind WHEN 'apply' THEN u.site ELSE json_extract(p.posting, '$.source') END AS site
       FROM core_tasks t
       JOIN ${WORKED} p ON p.job = t.job
       LEFT JOIN core_routes u ON u.job = t.job
       WHERE t.state = 'queued' AND t.kind IN ('apply', 'route')
       ORDER BY t.job`,
    )
    .all() as { job: number; kind: string; site: string | null }[];
  if (queued.length === 0) return [];
  return withLimits(boards, at, (limits) => {
    const views = new Map<string, SiteView>(SITES.map((site) => [site, limits.view(boards.pacing, site)]));
    return queued.flatMap(({ job, kind, site }) => {
      const view = views.get(site ?? "");
      if (!view) return [];
      const full = kind === "apply" && view.applications.remaining !== null && view.applications.remaining <= 0;
      return view.stopped || full ? [{ jobId: `job-${job}`, why: view.stopped ? stoppedWhy(view) : fullWhy(view) }] : [];
    });
  });
}

/** Whether an agent reads a portal or an application is under way and can go on now; one that waits for a board, for hours perhaps, or for something to be fixed cannot. */
export function atWork(db: DatabaseSync, places: Places, now: Date): boolean {
  if (readingPortal(db) || portalsDue(db, places, now, false).length > 0) return true;
  const asked = askedUnderWay(db);
  const own = underWay(db);
  if (asked.length + own.length === 0) return false;
  const boards = boardsOf(places);
  const at = now.toISOString();
  const goesOn = isWorking(db) && waitsFor(db, boards.pacing, at) === null;
  // One an agent is applying to is finished even when Autopilot is switched off or its day is over; one that only waits to be tried again is not.
  const applying = new Set(heldNow(db).flatMap((h) => (h.kind === "apply" ? [h.jobId] : [])));
  const open = [...asked.filter((job) => boards.pacing.parts.apply || applying.has(job)), ...own.filter((t) => goesOn || applying.has(t.job)).map((t) => t.job)];
  const waiting = new Set(jobsHeldByBoards(db, boards, at).map((w) => w.jobId));
  const stuck = db.prepare("SELECT 1 FROM core_jobs WHERE number = ? AND state = 'retrying' AND retry_at IS NULL");
  return open.some((id) => !waiting.has(id) && !stuck.get(Number(id.slice(4))));
}
