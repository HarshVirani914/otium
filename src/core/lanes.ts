// The two ways a job comes to be worked: Autopilot took it, or the user asked for it by hand.
// Owns reading the posting such a job is worked from and whose it is; both tables are written
// by the modules that take the jobs in.

import type { DatabaseSync } from "node:sqlite";

import type { ScoreBreakdown } from "../discovery/scoring.ts";
import type { Posting } from "../jobs/posting.ts";
import { Refusal } from "./refusal.ts";

export const ASKED = "asked";
export const AUTOPILOT = "autopilot";
/** Whose work a job is: Autopilot's, or an application the user asked for by hand. */
export type Lane = typeof ASKED | typeof AUTOPILOT;

/** The jobs worked on, as a table to join, each with its lane; those the user asked for by hand carry the order they were asked in. A job is in one lane only. */
export const WORKED = `(
  SELECT '${ASKED}' AS lane, job, posting, NULL AS score, NULL AS breakdown, number AS asked FROM asked_applications
  UNION ALL SELECT '${AUTOPILOT}', job, posting, score, breakdown, 0 FROM autopilot_jobs
)`;

/** The lane of a job; null for one that is only in the ledger. */
export function laneOf(db: DatabaseSync, jobId: string): Lane | null {
  const row = db.prepare(`SELECT lane FROM ${WORKED} WHERE job = ?`).get(Number(jobId.slice(4))) as { lane: Lane } | undefined;
  return row?.lane ?? null;
}

/** The posting a job is worked from, with its score where it has one. Refused when there is none. */
export function postingOfJob(db: DatabaseSync, jobId: string): { posting: Posting; score: number | null; breakdown: ScoreBreakdown | null } {
  const row = db.prepare(`SELECT posting, score, breakdown FROM ${WORKED} WHERE job = ?`).get(Number(jobId.slice(4))) as { posting: string; score: number | null; breakdown: string | null } | undefined;
  if (!row) throw new Refusal(`${jobId} has no posting to work from.`);
  return { posting: JSON.parse(row.posting) as Posting, score: row.score, breakdown: row.breakdown ? (JSON.parse(row.breakdown) as ScoreBreakdown) : null };
}
