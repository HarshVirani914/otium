// The stages the pipeline works itself between tailoring and applying: the gate passes a
// tailored job or parks it for the user with the reasons, staging puts a passed job's uploads in
// its folder, and a job parked for a cause goes on once the cause is fixed. Owns when each
// happens and what a job records of it; the rules are the gate's and the files are staging's.

import { askedUnderWay } from "../applying/asked.ts";
import { needsRoute, routeOf, systemFor } from "./routes.ts";
import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

import { siteOfUrl } from "../boards/sites.ts";
import type { SearchConfig } from "../discovery/search.ts";
import { searchOf } from "./search-of.ts";
import { documentBytes, rulesOf } from "./documents.ts";
import { readStaging, stageFiles } from "../documents/stage-files.ts";
import { checkReasons } from "../gate/rules.ts";
import { Settings } from "../settings/store.ts";
import { errorMessage } from "../util/error.ts";
import { checkContext, fixed, MODEL_WAIT } from "./causes.ts";
import type { Places } from "./command.ts";
import { isolated, transaction } from "./db.ts";
import { checkStale } from "./open-check.ts";
import type { CheckContext } from "./preflight/check.ts";
import { dueRetries, failJob } from "./failure.ts";
import { judge, matchOf, type Judged } from "./match.ts";
import { latestRun } from "./runs.ts";
import type { Change } from "./change.ts";
import { refill } from "./sourcing.ts";
import { postingOfJob, runNumber, WORKED } from "./sourcing-store.ts";
import { advance, GATE_PARKED, jobRecord, park, retryAgain, retryJob, skipJob, type State } from "./stages.ts";
import { applicationFor } from "./work/tailor.ts";

interface Ready {
  context: CheckContext;
  runbooksDir: string;
  stagingDir: string;
  search: SearchConfig;
}

function prepare(places: Places, now: Date): Ready {
  const settings = Settings.open(places.dataDir);
  try {
    const context = checkContext(places, now);
    const { env } = context;
    return {
      context,
      runbooksDir: env["AUTOPILOT_RUNBOOKS"] || "runbooks",
      stagingDir: env["AUTOPILOT_STAGING"] || "runs/staging",
      search: searchOf(settings, places.dataDir),
    };
  } finally {
    settings.close();
  }
}

/** The jobs of a run's batch, or those asked for by hand (null), that are in this state, or left it for a side state from this stage. */
function jobsOf(db: DatabaseSync, runId: string | null, state: State, stoppedAt: string | null = null): { id: string; why: string }[] {
  const rows = db
    .prepare(
      `SELECT j.number, j.why FROM core_jobs j JOIN ${WORKED} p ON p.job = j.number
       WHERE p.run IS ? AND j.state = ? AND (? IS NULL OR j.stopped_at = ?) ORDER BY p.score DESC, p.asked, j.number`,
    )
    .all(runNumber(runId), state, stoppedAt, stoppedAt) as { number: number; why: string | null }[];
  return rows.map((r) => ({ id: `job-${r.number}`, why: r.why ?? "" }));
}

const running = (db: DatabaseSync): string | null => {
  const run = latestRun(db);
  return run?.status === "running" ? run.id : null;
};

/** Whether the pipeline may move these jobs now: a run's only while it runs, those asked for by hand always. */
const goesOn = (db: DatabaseSync, runId: string | null): boolean => runId === null || running(db) === runId;

/**
 * Takes a job asked for by hand past tailoring and the gate: its documents came with it, and
 * asking was the user's decision, so nothing is scored or judged. One found on a job board waits
 * until an agent has followed it to where it is applied to.
 */
function pass(c: Change, id: string): void {
  if (needsRoute(postingOfJob(c.db, null, id).posting) && !routeOf(c.db, id)) return;
  advance(c, id, "tailored", { produced: { documents: "given with the request" } });
  advance(c, id, "gated", { produced: { passed: true, reasons: [], match: null } });
}

/**
 * Gates one tailored job by its fit, match and checks: a skip ends it, a failed check parks it
 * for the user with every reason, and a pass leaves it for staging.
 */
function gate(c: Change, runId: string, id: string, ready: Ready): void {
  const application = applicationFor(c.db, id);
  const { breakdown } = postingOfJob(c.db, runId, id);
  const fit = application?.fit;
  const match = fit && breakdown ? matchOf(breakdown, fit, ready.search) : null;
  const judged: Judged =
    application && fit && match
      ? judge(fit, match, checkReasons({ fit, commands: application.commands, written: application.written }), ready.search)
      : { action: "park", reasons: ["nothing was recorded of its tailoring"] };
  const reasons = judged.reasons.join("; ");
  advance(c, id, "gated", { tookIn: { folder: application ? join("applications", application.folder) : null }, produced: { passed: judged.action === "pass", reasons: judged.reasons, match } });
  if (judged.action === "skip") skipJob({ ...c, reason: reasons }, id);
  else if (judged.action === "park") park({ ...c, reason: reasons }, id, "needs_you", `${GATE_PARKED}${reasons}`);
}

/** Stages a job's uploads from what its tailoring recorded; returns where they are and what they are. */
async function uploads(db: DatabaseSync, places: Places, runId: string | null, id: string, ready: Ready) {
  const application = applicationFor(db, id);
  if (!application?.frontMatter) throw new Error(`nothing was recorded of the tailoring of ${id}`);
  const { posting } = postingOfJob(db, runId, id);
  const fm = application.frontMatter;
  const staging = await stageFiles(
    { rules: rulesOf(db), document: (file) => documentBytes(db, file), stagingDir: ready.stagingDir, dataDir: places.dataDir },
    { jobId: id, app: application.folder, language: fm["cv_lang"] === "de" ? "de" : "en", roleType: String(fm["role_type"] ?? "unknown"), coverLetter: fm["cover_letter"] !== false, given: runId === null },
  );
  return { application, posting, staging };
}

async function stage(db: DatabaseSync, places: Places, runId: string | null, id: string, ready: Ready, now: () => Date): Promise<void> {
  const change = (reason: string): Change => ({ db, who: "pipeline", reason, at: now().toISOString() });
  const still = (): boolean => goesOn(db, runId) && jobRecord(db, id).progress?.state === "gated";
  try {
    const { application, posting, staging } = await uploads(db, places, runId, id, ready);
    const system = systemFor(db, ready.runbooksDir, id, posting);
    // A page on a board is applied to only where an agent followed the job to.
    const board = routeOf(db, id) ? null : siteOfUrl(posting.applyUrl);
    transaction(db, () => {
      if (!still()) return;
      const c = change("documents staged");
      advance(c, id, "staged", {
        tookIn: { folder: join("applications", application.folder) },
        produced: { system, folder: staging.folder, documents: staging.documents.map((d) => d.name), anlagen: staging.anlagen.name, warnings: staging.warnings ?? [] },
      });
      if (board) park(c, id, "needs_you", `apply by hand on ${board}: where this job is applied to was never recorded`);
    });
  } catch (error) {
    const failure = errorMessage(error);
    transaction(db, () => {
      if (still()) failJob(change(failure), id, `staging failed: ${failure}`, ready.context);
    });
  }
}

/** Sends the parked jobs on whose next try is due, or whose cause is fixed. */
function requeue(db: DatabaseSync, runId: string | null, ready: Ready, now: () => Date): void {
  const pipeline = (reason: string): Change => ({ db, who: "pipeline", reason, at: now().toISOString() });
  const retrying = (id: string): boolean => goesOn(db, runId) && jobRecord(db, id).progress?.state === "retrying";
  for (const job of dueRetries(db, runId, now().toISOString())) {
    transaction(db, () => {
      if (retrying(job.id)) retryAgain(pipeline(`trying again after: ${job.why}`), job.id);
    });
  }
  const paused = latestRun(db)?.paused != null;
  for (const job of jobsOf(db, runId, "retrying")) {
    if (job.why === MODEL_WAIT ? paused : !fixed(ready.context, job.why, runId === null)) continue;
    transaction(db, () => {
      if (retrying(job.id)) retryJob(pipeline(`${job.why.replace("waiting for: ", "")} is there now`), job.id);
    });
  }
}

/** Moves the jobs asked for by hand, then those of the running run, on as far as the pipeline can by itself; does nothing when there are none. */
export async function releaseJobs(db: DatabaseSync, places: Places, now: () => Date, signal: AbortSignal): Promise<void> {
  if (askedUnderWay(db).length > 0) await release(db, places, null, now, signal);
  const runId = running(db);
  if (runId && !signal.aborted) await release(db, places, runId, now, signal);
}

async function release(db: DatabaseSync, places: Places, runId: string | null, now: () => Date, signal: AbortSignal): Promise<void> {
  const ready = prepare(places, now());
  const pipeline = (reason: string): Change => ({ db, who: "pipeline", reason, at: now().toISOString() });
  await checkStale(db, { ...ready.context, runbooksDir: ready.runbooksDir }, runId, now, signal);
  requeue(db, runId, ready, now);
  if (runId === null) {
    for (const job of jobsOf(db, null, "checked_open")) {
      transaction(db, () => {
        if (jobRecord(db, job.id).progress?.state === "checked_open") pass(pipeline("asked for by hand, with its documents"), job.id);
      });
    }
  } else judgeAndRefill(db, runId, ready, now);
  for (const job of jobsOf(db, runId, "gated")) {
    if (signal.aborted) return;
    await stage(db, places, runId, job.id, ready, now);
  }
  // The staging folder is not kept as long as a job may wait, so a staged job's uploads are made again when they are gone.
  for (const job of jobsOf(db, runId, "staged")) {
    if (signal.aborted) return;
    if (readStaging(ready, job.id)) continue;
    await uploads(db, places, runId, job.id, ready).catch((error: unknown) => {
      const failure = errorMessage(error);
      transaction(db, () => {
        if (goesOn(db, runId) && jobRecord(db, job.id).progress?.state === "staged") failJob(pipeline(failure), job.id, `staging again failed: ${failure}`, ready.context);
      });
    });
  }
}

/** Gates the run's tailored jobs and fills the slots the gate freed. */
function judgeAndRefill(db: DatabaseSync, runId: string, ready: Ready, now: () => Date): void {
  const pipeline = (reason: string): Change => ({ db, who: "pipeline", reason, at: now().toISOString() });
  for (const job of jobsOf(db, runId, "tailored")) {
    transaction(db, () => {
      if (running(db) !== runId || jobRecord(db, job.id).progress?.state !== "tailored") return;
      isolated(db, () => gate(pipeline("gate"), runId, job.id, ready), (failure) => failJob(pipeline(failure), job.id, `the gate failed: ${failure}`, ready.context));
    });
  }
  // After the gate, so that a job it skipped gives its slot away in the same pass.
  transaction(db, () => {
    if (running(db) === runId) refill(db, runId, ready.search.batchSize, now);
  });
}
