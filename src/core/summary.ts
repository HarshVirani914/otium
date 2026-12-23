// The summary of a run that stopped or closed: what was applied with its proof, what waits
// for the user and why, what was set aside or dropped, which portal accounts the agent made, and
// how long it took. Written as
// {run id}.md to read and {run id}.json for a program. Owns its content and when it is due.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { writeFileAtomic } from "../files/atomic.ts";
import { Settings } from "../settings/store.ts";
import type { Places } from "./command.ts";
import { eventsOf } from "./events.ts";
import { accountUses } from "./job-accounts.ts";
import { ledgerJob } from "./ledger.ts";
import { environmentOf } from "../settings/environment.ts";
import { latestRun, type Run } from "./runs.ts";

interface SummaryJob {
  jobId: string;
  company: string;
  role: string;
  url: string | null;
}

export interface RunSummary {
  run: Run;
  at: string;
  /** From the start to the last stop. */
  minutes: number;
  stopReason: string | null;
  applied: (SummaryJob & { at: string; proof: { by: string; url: string; screenshot: string; page: string } | null })[];
  needsYou: (SummaryJob & { why: string })[];
  /** Submitted, waiting for the confirmation mail. */
  unconfirmed: (SummaryJob & { why: string })[];
  retrying: (SummaryJob & { why: string })[];
  dropped: (SummaryJob & { why: string })[];
  /** Jobs of the batch the run did not finish; they carry over. */
  unfinished: number;
  /** The portal accounts the agent made for the run's jobs while it ran: site and login email, never a password. */
  accountsMade: (SummaryJob & { site: string; email: string; at: string })[];
}

function build(db: DatabaseSync, run: Run, now: Date): RunSummary {
  const stop = eventsOf(db, { kind: "run", id: run.id }).findLast((e) => e.kind === "run_stopped");
  const rows = db
    .prepare(
      `SELECT j.number, j.state, j.why, s.produced, s.at AS applied_at FROM core_jobs j
       JOIN core_postings p ON p.job = j.number AND p.run = ? AND p.outcome = 'selected'
       LEFT JOIN core_job_passes s ON s.number = j.number AND s.stage = 'applied'
       ORDER BY j.number`,
    )
    .all(Number(run.id.slice(4))) as { number: number; state: string; why: string | null; produced: string | null; applied_at: string | null }[];
  const end = stop?.at ?? run.updatedAt;
  const summary: RunSummary = {
    run,
    at: now.toISOString(),
    minutes: Math.max(0, Math.round((Date.parse(end) - Date.parse(run.startedAt)) / 60_000)),
    stopReason: stop && stop.reason !== "no reason given" ? stop.reason : null,
    applied: [],
    needsYou: [],
    unconfirmed: [],
    retrying: [],
    dropped: [],
    unfinished: 0,
    accountsMade: [],
  };
  for (const row of rows) {
    const { company, role, url } = ledgerJob(db, `job-${row.number}`);
    const job = { jobId: `job-${row.number}`, company, role, url: url || null };
    const why = row.why ?? "";
    if (row.state === "applied") {
      const produced = JSON.parse(row.produced ?? "{}") as { proof?: RunSummary["applied"][number]["proof"] };
      summary.applied.push({ ...job, at: row.applied_at ?? end, proof: produced.proof ?? null });
    } else if (row.state === "needs_you") summary.needsYou.push({ ...job, why });
    else if (row.state === "unconfirmed") summary.unconfirmed.push({ ...job, why });
    else if (row.state === "retrying") summary.retrying.push({ ...job, why });
    else if (row.state === "skipped" || row.state === "closed") summary.dropped.push({ ...job, why });
    else summary.unfinished += 1;
  }
  // One line per job and site: the made event of the sign-up and of the site's confirmation are one account.
  const jobs = new Map(rows.map((r) => [`job-${r.number}`, r]));
  const seen = new Set<string>();
  for (const u of accountUses(db)) {
    if (u.kind !== "account_made" || !jobs.has(u.job.id) || u.at < run.startedAt || u.at > end || seen.has(`${u.job.id} ${u.site}`)) continue;
    seen.add(`${u.job.id} ${u.site}`);
    const { url } = ledgerJob(db, u.job.id);
    summary.accountsMade.push({ jobId: u.job.id, company: u.job.company, role: u.job.role, url: url || null, site: u.site, email: u.email, at: u.at });
  }
  return summary;
}

function render(s: RunSummary): string {
  const line = (j: SummaryJob, rest: string): string => `- ${j.company}, ${j.role} (${j.jobId})${rest}`;
  const section = (title: string, lines: string[]): string[] => (lines.length === 0 ? [] : ["", `## ${title} (${lines.length})`, "", ...lines]);
  return [
    `# ${s.run.id}: ${s.run.status}${s.stopReason ? ` (${s.stopReason})` : ""}`,
    "",
    `${s.run.dryRun ? "Dry run" : "Live run"}, started ${s.run.startedAt}, ${s.minutes} minutes.`,
    `${s.applied.length} applied, ${s.unconfirmed.length} sent and waiting for a confirmation, ${s.needsYou.length} wait for you, ${s.retrying.length} set aside to try again, ${s.unfinished} unfinished.`,
    ...section("Applied", s.applied.map((j) => line(j, j.proof ? `: proof ${j.proof.screenshot}` : ": no proof recorded"))),
    ...section("Sent, waiting for a confirmation", s.unconfirmed.map((j) => line(j, ""))),
    ...section("Waiting for you", s.needsYou.map((j) => line(j, `: ${j.why}${j.url ? `\n  ${j.url}` : ""}`))),
    ...section("Set aside to try again", s.retrying.map((j) => line(j, `: ${j.why}`))),
    ...section("Dropped", s.dropped.map((j) => line(j, `: ${j.why}`))),
    ...section("Portal accounts made", s.accountsMade.map((a) => line(a, `: ${a.site} as ${a.email}`))),
    "",
  ].join("\n");
}

/** The pipeline's step that writes the newest run's summary once it has stopped, and again once it closes. */
export function summariseWhenEnded(db: DatabaseSync, places: Places, now: () => Date): () => Promise<void> {
  let written = "";
  return async () => {
    const run = latestRun(db);
    if (!run || run.status === "running" || written === `${run.id} ${run.updatedAt}`) return;
    const settings = Settings.open(places.dataDir);
    let dir: string;
    try {
      // A folder of its own: summaries older releases left there name their runs the same way.
      dir = join(environmentOf(places, settings)["AUTOPILOT_SUMMARY_DIR"] || "runs/summaries", "core");
    } finally {
      settings.close();
    }
    const summary = build(db, run, now());
    mkdirSync(dir, { recursive: true });
    writeFileAtomic(join(dir, `${run.id}.json`), `${JSON.stringify(summary, null, 2)}\n`);
    writeFileAtomic(join(dir, `${run.id}.md`), render(summary));
    written = `${run.id} ${run.updatedAt}`;
  };
}
