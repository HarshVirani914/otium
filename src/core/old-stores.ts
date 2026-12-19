// Reading what the runs of the removed pipeline left behind, for the ledger to take in. Read
// only, and outside the core's transaction. The run history is read straight from its file, so
// the core does not depend on the code that wrote it.

import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { Refusal } from "./refusal.ts";
import type { Channel, TrackerStatus } from "./statuses.ts";

export const OLD_STORES = ["tracker", "run_history"] as const;
export type OldStore = (typeof OLD_STORES)[number];

/** One row of an old store as the ledger takes it in; `ref` identifies it there for good. */
export interface OldRow {
  ref: string;
  company: string;
  role: string;
  url: string;
  status: TrackerStatus;
  /** When the status last changed. */
  changed: string;
  channel: Channel;
  notes: string;
  /** Where the row says the application's files are, when the store knows. */
  folder?: string;
}

export interface Reading {
  source: OldStore;
  /** False when there is no such store to read. */
  found: boolean;
  rows: OldRow[];
  /** Rows read that cannot become part of the ledger, and why. */
  unstored: { ref: string; why: string }[];
}

const NAMELESS = "it has no company or role";

type HistoryRow = { run_id: string; job_id: string; state: string; updated_at: string; company: string | null; title: string | null; apply_url: string | null };

// The jobs the user has been in touch with: what a live run submitted, handed over or drafted,
// and any job whose Submit was clicked. A job that only failed is free to be tried again.
const HISTORY = `
SELECT j.run_id, j.job_id, j.state, j.updated_at, p.company, p.title, p.apply_url
  FROM jobs j
  JOIN runs r ON r.id = j.run_id
  LEFT JOIN postings p ON p.id = j.job_id
 WHERE (r.dry_run = 0 AND j.state IN ('submitted', 'needs-you', 'released'))
    OR EXISTS (SELECT 1 FROM applications a WHERE a.run_id = j.run_id AND a.job_id = j.job_id AND a.submit_clicked_at IS NOT NULL)
 ORDER BY j.updated_at, j.run_id, j.job_id`;

// A job the removed pipeline let go but never sent was drafted and is no further along.
const HISTORY_STATUS: Record<string, TrackerStatus> = { submitted: "Submitted", released: "Drafting" };

/** What the removed pipeline's runs did with jobs, from its tables in the state database. */
export function readRunHistory(stateDb: string): Reading {
  const reading: Reading = { source: "run_history", found: existsSync(stateDb), rows: [], unstored: [] };
  if (!reading.found) return reading;
  let rows: HistoryRow[];
  try {
    const db = new DatabaseSync(stateDb, { readOnly: true });
    try {
      // The portals' pacing keeps its counts in the same file, which may hold nothing else.
      const ran = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'jobs'").get() !== undefined;
      rows = ran ? (db.prepare(HISTORY).all() as HistoryRow[]) : [];
    } finally {
      db.close();
    }
  } catch (error) {
    throw new Refusal(`Cannot read the run history ${stateDb}: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const r of rows) {
    const ref = `${r.run_id}/${r.job_id}`;
    if (r.company === null || r.title === null) reading.unstored.push({ ref, why: "its posting is no longer kept" });
    else if (r.company.trim() === "" || r.title.trim() === "") reading.unstored.push({ ref, why: NAMELESS });
    else reading.rows.push({ ref, company: r.company, role: r.title, url: r.apply_url ?? "", status: HISTORY_STATUS[r.state] ?? "NeedsYou", changed: r.updated_at, channel: "autopilot", notes: "" });
  }
  return reading;
}
