// Puts a database of today back to the version before runs were removed, and seeds what a user's
// database then held of them. Through SQL, since no command makes a run any more. Holds no test.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Brings back the tables the last migration dropped or changed; for a database that has seen no use yet. */
export const UNDO_NO_RUNS = `
  DROP TABLE core_setup;
  DROP TABLE autopilot_jobs;
  CREATE TABLE autopilot_jobs (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    job INTEGER NOT NULL UNIQUE REFERENCES core_jobs(number),
    found INTEGER NOT NULL UNIQUE,
    search TEXT NOT NULL,
    posting TEXT NOT NULL,
    score REAL NOT NULL,
    breakdown TEXT NOT NULL,
    taken_at TEXT NOT NULL
  );
  DROP TABLE core_portal_reads;
  CREATE TABLE core_portal_reads (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    run INTEGER NOT NULL REFERENCES core_runs(number),
    site TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('queued', 'held', 'done', 'blocked', 'cancelled')),
    holder TEXT,
    expires_at TEXT,
    UNIQUE (run, site)
  );
  CREATE TABLE core_sourcing (
    run INTEGER PRIMARY KEY REFERENCES core_runs(number),
    state TEXT NOT NULL,
    sources INTEGER NOT NULL,
    error TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    quota TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE core_sources_read (
    run INTEGER NOT NULL REFERENCES core_runs(number),
    key TEXT NOT NULL,
    system TEXT NOT NULL,
    board TEXT NOT NULL,
    error TEXT,
    PRIMARY KEY (run, key)
  );
  CREATE TABLE core_postings (
    run INTEGER NOT NULL REFERENCES core_runs(number),
    id TEXT NOT NULL,
    merge_key TEXT NOT NULL,
    outcome TEXT NOT NULL,
    reason TEXT,
    score REAL,
    job INTEGER REFERENCES core_ledger(number),
    posting TEXT NOT NULL,
    breakdown TEXT,
    PRIMARY KEY (run, id)
  );
`;

export interface OldJob {
  company: string;
  /** Where it stood; a job being applied to has a held task, one waiting for an agent a queued one. */
  state: "checked_open" | "staged" | "applying" | "applied" | "skipped";
  posting: object;
  /** When its Submit was clicked. */
  sentAt?: string;
  /** It is applying, and its task waits for an agent to try again. */
  waiting?: boolean;
  /** The runs that had it in their batch; the newest one unless given. */
  runs?: number[];
}

/** A score as sourcing explained it. */
const breakdownOf = (total: number) => ({
  total,
  mustHaves: { score: 1, weight: 0.5, covered: ["python"], missing: [] },
  roleType: { score: 1, weight: 0.25, type: "full-time", tier: "job type and level" },
  freshness: { score: 1, weight: 0.15, ageDays: 0 },
  angle: { score: 0, weight: 0.1, angle: null, keywords: [] },
  german: { level: null, phrase: null, waived: false },
});

const OLD = "2026-11-10T20:00:00.000Z";

/** Seeds two runs, the second stopped with work in hand, and their jobs, as the version with runs left them. */
export function seedOldRuns(data: string, jobs: OldJob[]): void {
  const db = new DatabaseSync(join(data, "otium.db"));
  try {
    db.exec("BEGIN");
    db.exec("DELETE FROM core_migrations WHERE number >= (SELECT MAX(number) - 1 FROM core_migrations)");
    db.exec(UNDO_NO_RUNS);
    const run = db.prepare("INSERT INTO core_runs (number, status, dry_run, started_at, updated_at) VALUES (?, ?, 0, ?, ?)");
    run.run(1, "closed", "2026-11-09T20:00:00.000Z", "2026-11-09T23:00:00.000Z");
    run.run(2, "stopped", OLD, OLD);
    const event = db.prepare("INSERT INTO core_events (subject_kind, subject_id, kind, who, reason, change, at) VALUES ('run', ?, ?, 'cli', ?, json_object('from', NULL, 'to', 'running'), ?)");
    event.run("run-2", "run_started", "the evening run", OLD);
    event.run("run-2", "run_stopped", "going to bed", OLD);
    db.prepare("INSERT INTO core_sourcing (run, state, sources, started_at) VALUES (2, 'done', 1, ?)").run(OLD);
    db.prepare("INSERT INTO core_portal_reads (run, site, state) VALUES (2, 'linkedin', 'queued')").run();
    jobs.forEach((job, i) => {
      const n = i + 1;
      const title = (job.posting as { title?: string }).title ?? "Engineer";
      const url = (job.posting as { applyUrl?: string }).applyUrl ?? "";
      const status = job.state === "applied" ? "Submitted" : job.state === "skipped" ? "Skipped" : "Drafting";
      db.prepare("INSERT INTO core_ledger (number, company, role, url, status, added_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(n, job.company, title, url, status, OLD, OLD);
      db.prepare("INSERT INTO core_ledger_names (source, ref, number, company, role, url) VALUES ('sourcing', ?, ?, ?, ?, ?)").run(`job-${n}`, n, job.company, title, url);
      db.prepare("INSERT INTO core_jobs (number, state, open_at) VALUES (?, ?, ?)").run(n, job.state, OLD);
      for (const r of job.runs ?? [2]) {
        db.prepare("INSERT INTO core_postings (run, id, merge_key, outcome, score, job, posting, breakdown) VALUES (?, ?, '', 'selected', ?, ?, ?, ?)").run(r, `old-${n}`, 60 + r, n, JSON.stringify({ ...job.posting, fromRun: r }), JSON.stringify(breakdownOf(60 + r)));
      }
      const attempt = job.sentAt ? JSON.stringify({ submitClickedAt: job.sentAt, clearedAt: job.sentAt }) : null;
      if (job.state !== "checked_open") db.prepare("INSERT INTO core_applications (run, job, folder, attempt) VALUES (2, ?, ?, ?)").run(n, `old-${n}`, attempt);
      if (job.state === "applying" && !job.waiting) db.prepare("INSERT INTO core_tasks (run, job, kind, state, holder, expires_at) VALUES (2, ?, 'apply', 'held', ?, ?)").run(n, `agent:old-${n}`, "2026-11-10T20:30:00.000Z");
      else if (job.waiting || job.state === "checked_open" || job.state === "staged") db.prepare("INSERT INTO core_tasks (run, job, kind, state) VALUES (2, ?, ?, 'queued')").run(n, job.state === "checked_open" ? "tailor" : "apply");
    });
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
