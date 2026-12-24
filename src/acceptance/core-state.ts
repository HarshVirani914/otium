// Reads what the night and the morning left in the core's state, in the shape the acceptance
// criteria judge. Reads only; judges nothing (check*.ts do).

import { existsSync } from "node:fs";
import { join } from "node:path";

import { attemptOf } from "../core/attempts.ts";
import { autopilotOf, takenJobs } from "../core/autopilot-state.ts";
import { openCoreDatabase } from "../core/db.ts";
import { ledgerJobs } from "../core/ledger.ts";
import { routeOf } from "../core/routes.ts";
import { postingOfJob } from "../core/lanes.ts";
import { entryOf, portalEntry, sourceState } from "../core/source-state.ts";
import { jobRecord, type JobRecord } from "../core/stages.ts";
import { configuredSources } from "../search/sources.ts";
import type { NightRecord, PipelineJob, PipelineRecord } from "./check.ts";

type Progress = NonNullable<JobRecord["progress"]>;

/** The kind of flag the criteria name, read from what the job waits for. */
function flagOf(why: string): string {
  if (/captcha/i.test(why)) return "captcha";
  if (/step cap/i.test(why)) return "step-cap";
  if (/question/i.test(why)) return "unknown-question";
  if (/log ?in|sign ?in/i.test(why)) return "login";
  return "error";
}

/** A core state in the words of the criteria: released is a job waiting for its board's cap. */
function stateOf({ state }: Progress): string {
  if (state === "applied") return "submitted";
  if (state === "needs_you") return "needs-you";
  if (state === "skipped" || state === "closed") return "skipped";
  if (state === "retrying") return "failed";
  if (state === "staged" || state === "checked_open") return "released";
  return state;
}

function reasonOf({ state, cause, why }: Progress): string | null {
  if (cause === "no_way_to_apply") return `no application found: ${why}`;
  if (state === "closed") return `closed: ${why}`;
  return why;
}

/** What is left to do for a job in these states: nothing, for the checker. */
const OVER = ["submitted", "needs-you", "skipped", "failed", "released"];

/** What Autopilot did, every job that entered the stages and what was recorded on the way; no run before it was ever switched on. */
export function readPipeline(dataDir: string): PipelineRecord {
  if (!existsSync(join(dataDir, "otium.db"))) return { run: null, jobs: [] };
  const db = openCoreDatabase(dataDir);
  try {
    const autopilot = autopilotOf(db);
    if (autopilot.changedAt === null) return { run: null, jobs: [] };
    const links = db.prepare("SELECT url, page_url FROM found_links WHERE job = ?");
    const urls = new Map(
      takenJobs(db).map((t) => [t.job, new Set([postingOfJob(db, t.job)?.posting.applyUrl, ...(t.found === null ? [] : links.all(t.found)).flatMap((l) => [l["url"], l["page_url"]])].filter((u): u is string => typeof u === "string"))]),
    );

    const configured = configuredSources(db, { dataDir, env: {}, stateDb: "" }, new Date());
    // A portal behind a wall is left alone, as it must be: it is not a source that failed.
    const walled = configured.portals.filter((site) => db.prepare("SELECT state FROM core_portal_reads WHERE site = ? ORDER BY number DESC LIMIT 1").get(site)?.["state"] === "blocked");
    const sources = [...configured.portals.filter((site) => !walled.includes(site)).map(portalEntry), ...configured.sources.map(entryOf)].map((e) => sourceState(db, e, configured));
    const unread = sources.filter((s) => s.lastReadAt === null || s.error !== null).length;

    const jobs: PipelineJob[] = [];
    const night: NightRecord = { discovery: [{ sources: sources.length, read: sources.length - unread, unread, outcome: "done" }], drafts: [], formValues: [] };
    for (const entry of ledgerJobs(db)) {
      const { progress, stages } = jobRecord(db, entry.id);
      if (!progress) continue;
      const attempt = attemptOf(db, entry.id);
      const reached = attempt.task !== "" || attempt.submitClickedAt !== null;
      jobs.push({
        jobId: entry.id,
        state: stateOf(progress),
        reason: reasonOf(progress),
        title: entry.role,
        applyUrl: reached ? (routeOf(db, entry.id)?.url ?? entry.url) : null,
        sourceUrls: [...(urls.get(entry.id) ?? [])],
        flagKind: progress.state === "needs_you" ? flagOf(progress.why ?? "") : null,
        openCheck: progress.state === "closed" ? "closed" : null,
      });
      const row = db.prepare("SELECT fit, commands FROM core_applications WHERE job = ?").get(Number(entry.id.slice(4))) as { fit: string | null; commands: string } | undefined;
      if (row && stages.some((s) => s.stage === "tailored")) {
        const commands = JSON.parse(row.commands) as { command: string; exitCode: number }[];
        night.drafts.push({
          jobId: entry.id,
          verdict: row.fit ? ((JSON.parse(row.fit) as { verdict?: string }).verdict ?? null) : null,
          commands: Object.fromEntries(commands.map((c) => [c.command, c.exitCode])),
        });
      }
      night.formValues.push(...attempt.answers.map((a) => ({ jobId: entry.id, field: a.field, source: a.source, ref: a.ref })));
    }
    const over = jobs.every((j) => OVER.includes(j.state));
    const waiting = jobs.some((j) => j.state === "released");
    const run = { id: "Autopilot", dryRun: autopilot.practice, status: over && !waiting ? "finished" : "running", phase: "applying" };
    // The core does not meter the model, so it reports no tokens.
    return { run, jobs, night, usage: null };
  } finally {
    db.close();
  }
}
