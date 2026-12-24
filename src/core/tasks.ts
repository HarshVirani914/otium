// Tasks and leases: the work a job needs from an agent, who holds it and until when. A task is
// queued while its job waits for the work, held under a lease by one agent, and closed for good
// when it is reported, cancelled or its lease runs out. Owns the task table and its events; it
// does none of the work.

import type { Posting } from "../jobs/posting.ts";
import type { DatabaseSync } from "node:sqlite";

import { appendEvent, type Who } from "./events.ts";
import { anyReadOverdue, cancelReads, expireReads, renewReads } from "./portal-reads.ts";
import { Refusal } from "./refusal.ts";
import { latestRun } from "./runs.ts";
import { ASKED, AUTOPILOT, laneOutsideRuns, WORKED, type Lane } from "./sourcing-store.ts";
import type { Change } from "./change.ts";
import { backToStaged, park, parkUnconfirmed } from "./stages.ts";
import type { AgentStage } from "./work/stage.ts";
import { freshSince } from "./open-check.ts";
import { AGENT_STAGES, stageFor } from "./work/list.ts";

export const LEASE_MS = 30 * 60_000;
/** The longest one task is worked, however often its lease is renewed: past it the agent is going round in circles. */
const MAX_HELD_MS = 60 * 60_000;
/** How often a job's stage may time out in one run before the job is set aside. */
const MAX_TIMEOUTS = 2;

type TaskState = "queued" | "held" | "done" | "failed" | "expired" | "cancelled";

export interface Task {
  id: string;
  /** Null for a job Autopilot took or the user asked for by hand, which belongs to no run. */
  runId: string | null;
  jobId: string;
  /** The stage whose work it is. */
  kind: string;
  /** When the lease runs out unless it is renewed. */
  expiresAt: string;
}

type Row = { number: number; run: number | null; job: number; kind: string; state: TaskState; holder: string | null; expires_at: string | null };

const idOf = (number: number): string => `task-${number}`;
const toTask = (r: Row, expiresAt: string): Task => ({ id: idOf(r.number), runId: r.run === null ? null : `run-${r.run}`, jobId: `job-${r.job}`, kind: r.kind, expiresAt });
const leaseFrom = (at: string): string => new Date(Date.parse(at) + LEASE_MS).toISOString();

/** The name a task is held under: the agent, and its worker where one harness runs several. */
export function holderOf(who: Who, worker?: string): string {
  return worker === undefined ? who : `${who}/${worker}`;
}

function event(c: Change, r: Row, kind: string, to: TaskState, reason: string): void {
  appendEvent(c.db, { subject: { kind: "job", id: `job-${r.job}` }, kind, who: c.who, reason, change: { from: r.state, to }, at: c.at });
}

function close(c: Change, r: Row, to: TaskState, kind: string, reason: string): void {
  c.db.prepare("UPDATE core_tasks SET state = ? WHERE number = ?").run(to, r.number);
  event(c, r, kind, to, reason);
}

const openTasks = (db: DatabaseSync, where: string, ...values: number[]): Row[] =>
  db.prepare(`SELECT * FROM core_tasks WHERE state IN ('queued', 'held') AND ${where} ORDER BY number`).all(...values) as Row[];

// A posting that cannot be read is nobody's special work: the ordinary stage takes it, and
// handing that task out parks the job with the reason.
function readable(posting: string): Posting | undefined {
  try {
    return JSON.parse(posting) as Posting;
  } catch {
    return undefined;
  }
}

/**
 * Brings a job's task in step with the job: one is queued while the job waits for a stage an
 * agent works and is in the open run's batch, Autopilot's or asked for by hand, and an open one
 * is cancelled once it does not.
 */
export function syncTask(c: Change, jobId: string): void {
  const job = Number(jobId.slice(4));
  const state = (c.db.prepare("SELECT state FROM core_jobs WHERE number = ?").get(job) as { state: string } | undefined)?.state ?? "unknown";
  const run = latestRun(c.db);
  const worked = c.db.prepare(`SELECT lane, posting FROM ${WORKED} WHERE run IS ? AND job = ?`);
  const own = worked.get(null, job) as { lane: Lane; posting: string } | undefined;
  const number = own ? null : run ? Number(run.id.slice(4)) : 0;
  const row = own ?? (worked.get(number, job) as { lane: Lane; posting: string } | undefined);
  const posting = row && readable(row.posting);
  const stage = stageFor(state, (s) => !(own?.lane === ASKED && s.writes) && (s.wants === undefined || (posting !== undefined && s.wants(c.db, jobId, posting))));
  const kind = stage?.kind;
  const [open] = openTasks(c.db, "job = ?", job);
  if (open && open.kind === kind) return;
  if (open) close(c, open, "cancelled", "task_cancelled", `${idOf(open.number)}: the job is ${state}`);
  if (kind === undefined || row === undefined) return;
  if (!own && (!run || run.status === "closed")) return;
  if (stage?.idle?.(c.db, own ? null : (run?.id ?? null), jobId)) return;
  c.db.prepare("INSERT INTO core_tasks (run, job, kind, state) VALUES (?, ?, ?, 'queued')").run(number, job, kind);
}

/**
 * Settles a job whose work at a claiming stage (applying) ended without a report: back to staged
 * when nothing was sent, so that it is applied again from the start; to the user when the stage
 * says something may have been sent (a Submit click went to the browser), never back to staged.
 * Returns whether it went to the user.
 */
export function settleJob(c: Change, jobId: string, why: string): boolean {
  const state = (c.db.prepare("SELECT state FROM core_jobs WHERE number = ?").get(Number(jobId.slice(4))) as { state: string } | undefined)?.state;
  const stage = AGENT_STAGES.find((s) => s.claimedAs !== undefined && s.claimedAs === state);
  if (!stage) return false;
  const ask = stage.mustAsk?.(c.db, jobId) ?? null;
  if (ask) {
    holdBack({ ...c, reason: `${ask}. ${why}` }, stage, jobId, `${ask}. ${why}`);
    return true;
  }
  stage.release?.(c.db, jobId);
  backToStaged({ ...c, reason: `${why}; nothing was sent, so it is applied again from the start` }, jobId);
  return false;
}

/**
 * Sets aside a job its stage's mustAsk holds back: to wait for its confirmation (unconfirmed)
 * where the stage says so, else for the user.
 */
export function holdBack(c: Change, stage: Pick<AgentStage<unknown>, "waitsFor">, jobId: string, why: string): void {
  if (stage.waitsFor === "unconfirmed") parkUnconfirmed(c, jobId, why);
  else park(c, jobId, "needs_you", why);
}

/** Cancels every open task of a run that is closed for good, and settles the jobs its agents were applying to. */
export function cancelTasks(c: Change, runId: string): void {
  cancelReads(c, runId, `${runId} is closed`);
  for (const r of openTasks(c.db, "run = ?", Number(runId.slice(4)))) close(c, r, "cancelled", "task_cancelled", `${idOf(r.number)}: ${runId} is closed`);
  const claimed = AGENT_STAGES.flatMap((s) => (s.claimedAs ? [s.claimedAs] : []));
  const jobs = c.db.prepare("SELECT DISTINCT j.number FROM core_jobs j JOIN core_postings p ON p.job = j.number AND p.run = ? AND p.outcome = 'selected' WHERE j.state IN (SELECT value FROM json_each(?))").all(Number(runId.slice(4)), JSON.stringify(claimed)) as { number: number }[];
  for (const { number } of jobs) settleJob({ ...c, who: "pipeline" }, `job-${number}`, `${runId} was closed while the job was being applied to`);
}

const AUTOPILOTS = "t.run IS NULL AND t.job IN (SELECT job FROM autopilot_jobs)";
const PAUSED = "EXISTS (SELECT 1 FROM autopilot WHERE paused IS NOT NULL)";

// A stopped run's tasks cannot be renewed and the agents of a paused run or Autopilot have no
// model, so no lease runs out until the work goes on.
const heldNow = `SELECT t.* FROM core_tasks t LEFT JOIN core_runs r ON r.number = t.run WHERE t.state = 'held' AND CASE WHEN t.run IS NULL THEN NOT (${AUTOPILOTS} AND ${PAUSED}) ELSE r.status = 'running' AND r.paused IS NULL END`;
const silent = (db: DatabaseSync, at: string): Row[] => db.prepare(`${heldNow} AND t.expires_at <= ?`).all(at) as Row[];

// Counted from the claim, or from when the work last went on so that a wait is not held against the agent.
const endless = (db: DatabaseSync, at: string): Row[] =>
  db
    .prepare(
      `${heldNow} AND (SELECT max(e.at) FROM core_events e WHERE (e.kind = 'run_resumed' AND t.run IS NOT NULL) OR (e.kind = 'autopilot_resumed' AND ${AUTOPILOTS}) OR (e.kind = 'task_claimed' AND e.reason LIKE 'task-' || t.number || ' claimed %')) <= ?`,
    )
    .all(new Date(Date.parse(at) - MAX_HELD_MS).toISOString()) as Row[];

const overdue = (db: DatabaseSync, at: string): Row[] => {
  const late = silent(db, at);
  return [...late, ...endless(db, at).filter((r) => !late.some((l) => l.number === r.number))];
};

/** Starts the leases of a resumed run's held tasks afresh. */
export function renewTasks(c: Change, runId: string): void {
  renewReads(c, runId);
  for (const r of openTasks(c.db, "run = ?", Number(runId.slice(4)))) if (r.state === "held") renew(c, r);
}

const heldByAutopilot = (db: DatabaseSync): Row[] => db.prepare(`SELECT t.* FROM core_tasks t WHERE ${AUTOPILOTS} AND t.state = 'held' ORDER BY t.number`).all() as Row[];

/** Starts the leases of Autopilot's held tasks afresh, once the model answers again. */
export function renewAutopilotTasks(c: Change): void {
  for (const r of heldByAutopilot(c.db)) renew(c, r);
}

/**
 * Takes Autopilot's tasks back from the agents that hold them; the jobs wait where they are. An
 * application whose Submit was clicked is left with its agent, which still has to prove it.
 */
export function takeBackAutopilotTasks(c: Change, why: string): void {
  const pipeline: Change = { ...c, who: "pipeline" };
  for (const r of heldByAutopilot(c.db)) {
    const jobId = `job-${r.job}`;
    if (AGENT_STAGES.find((s) => s.kind === r.kind)?.mustAsk?.(c.db, jobId)) continue;
    close(pipeline, r, "cancelled", "task_cancelled", `${idOf(r.number)}: ${why}`);
    settleJob(pipeline, jobId, why);
    syncTask(pipeline, jobId);
  }
}

/** Whether any lease has run out, so that a caller need not lock the database to find none. */
export const anyOverdue = (db: DatabaseSync, at: string): boolean => overdue(db, at).length > 0 || anyReadOverdue(db, at);

/** Closes every task that ran out of time and queues its job again; a job that keeps running out goes to the user instead, so the run moves on. */
export function expireTasks(c: Change): void {
  const pipeline: Change = { ...c, who: "pipeline" };
  expireReads(c);
  const late = new Set(silent(c.db, c.at).map((r) => r.number));
  for (const r of overdue(c.db, c.at)) {
    const stuck = !late.has(r.number);
    close(pipeline, r, "expired", "task_expired", stuck ? `${idOf(r.number)}: worked for over an hour without finishing` : `${idOf(r.number)}: the lease of ${r.holder} ran out`);
    const { times } = c.db.prepare("SELECT count(*) AS times FROM core_tasks WHERE run IS ? AND job = ? AND kind = ? AND state = 'expired'").get(r.run, r.job, r.kind) as { times: number };
    const why = `the ${r.kind} step did not finish${stuck ? " within an hour" : ` ${times} times`}, so it was set aside`;
    // A job whose Submit click may have been sent goes to the user however often it timed out.
    if (settleJob(pipeline, `job-${r.job}`, `${idOf(r.number)} ran out of time`)) continue;
    if (stuck || times >= MAX_TIMEOUTS) park({ ...pipeline, reason: why }, `job-${r.job}`, "needs_you", why);
    else syncTask(pipeline, `job-${r.job}`);
  }
}

function renew(c: Change, r: Row): Task {
  const expiresAt = leaseFrom(c.at);
  c.db.prepare("UPDATE core_tasks SET expires_at = ? WHERE number = ?").run(expiresAt, r.number);
  return toTask(r, expiresAt);
}

// The tasks in an agent's hands: a stopped run's agent is off the pages, so its tasks are in nobody's way.
const AT_WORK = "SELECT 1 FROM core_tasks h LEFT JOIN core_runs hr ON hr.number = h.run WHERE h.state = 'held' AND (h.run IS NULL OR hr.status = 'running')";

/** What holds tasks back: the boards that are stopped or take no more applications, and why Autopilot waits (null when it does not). */
export interface Held {
  stopped: string[];
  full: string[];
  autopilot: string | null;
}

/** The queued task of a lane that may be handed out now, best-scored first, or of those asked for by hand in the order asked; the one place that says what a board stop, a one-at-a-time stage or a stale open check holds back. */
export function nextQueued(db: DatabaseSync, lane: Lane, held: Held, at: string): Row | undefined {
  if (lane === AUTOPILOT && held.autopilot !== null) return undefined;
  // Stages that run one at a time, and those whose work needs a posting known to be open.
  const alone = AGENT_STAGES.filter((s) => s.exclusive).map((s) => s.kind);
  const open = AGENT_STAGES.filter((s) => s.needsOpen).map((s) => s.kind);
  return db
    .prepare(
      `SELECT t.* FROM core_tasks t
       JOIN ${WORKED} p ON p.run IS t.run AND p.job = t.job
       JOIN core_jobs j ON j.number = t.job
       WHERE p.lane = ? AND t.state = 'queued'
       AND NOT (t.kind IN (SELECT value FROM json_each(?)) AND EXISTS (${AT_WORK} AND h.kind = t.kind))
       AND NOT (t.kind IN ('apply', 'route') AND EXISTS (SELECT 1 FROM core_portal_reads r JOIN core_runs rr ON rr.number = r.run WHERE r.state = 'held' AND rr.status = 'running'))
       AND NOT (t.kind IN ('apply', 'route') AND EXISTS (${AT_WORK} AND h.kind IN ('apply', 'route')))
       AND NOT (t.kind = 'apply' AND EXISTS (SELECT 1 FROM core_routes u WHERE u.job = t.job AND u.site IN (SELECT value FROM json_each(?))))
       AND NOT (t.kind = 'route' AND json_extract(p.posting, '$.source') IN (SELECT value FROM json_each(?)))
       AND NOT (t.kind IN (SELECT value FROM json_each(?)) AND (j.open_at IS NULL OR j.open_at < ?))
       ORDER BY p.score DESC, p.asked, t.number LIMIT 1`,
    )
    .get(lane, JSON.stringify(alone), JSON.stringify(held.full), JSON.stringify(held.stopped), JSON.stringify(open), freshSince(new Date(at))) as Row | undefined;
}

/** Whether an agent holds a task outside a run: Autopilot's, or one the user asked for by hand. */
export const heldOutsideRuns = (db: DatabaseSync): boolean => db.prepare("SELECT 1 FROM core_tasks WHERE run IS NULL AND state = 'held'").get() !== undefined;

/**
 * Takes the tasks a stopped run left with its agent back, so that the browser and `holder` are free
 * for what goes on without the run: only one application is ever under way. A job whose Submit was
 * clicked waits for its confirmation; every other one is worked again when the run goes on.
 */
function takeBack(c: Change, holder: string): void {
  const left = c.db
    .prepare("SELECT t.* FROM core_tasks t JOIN core_runs r ON r.number = t.run WHERE t.state = 'held' AND r.status = 'stopped' AND (t.kind IN ('apply', 'route') OR t.holder = ?) ORDER BY t.number")
    .all(holder) as Row[];
  const pipeline: Change = { ...c, who: "pipeline" };
  for (const r of left) {
    const why = `run-${r.run} is stopped, and other applications go on`;
    close(pipeline, r, "cancelled", "task_cancelled", `${idOf(r.number)}: ${why}`);
    settleJob(pipeline, `job-${r.job}`, why);
    syncTask(pipeline, `job-${r.job}`);
  }
}

/**
 * The task `holder` holds, or the next one, which it then holds: what the user asked for by hand
 * first, in the order asked, then the best-scored of the running run or, without one, of
 * Autopilot. Null when none waits or whose turn it is is paused.
 */
export function claimTask(c: Change, holder: string, back: Held): Task | null {
  expireTasks(c);
  const run = latestRun(c.db);
  const working = run?.status === "running" && !run.paused ? run.id : null;
  const [held] = c.db.prepare("SELECT * FROM core_tasks WHERE state = 'held' AND holder = ?").all(holder) as Row[];
  const goesOn = held && (held.run === null ? !waitsForModel(c.db, held) : `run-${held.run}` === working);
  if (held && goesOn) return renew(c, held);
  // A held task that waits for the model stays with its agent; a stopped run's does too, unless other work needs the agent.
  if (held && !(held.run !== null && run?.status === "stopped")) return null;
  const next = nextQueued(c.db, ASKED, back, c.at) ?? nextQueued(c.db, working ?? AUTOPILOT, back, c.at);
  if (!next) return null;
  if (next.run === null) takeBack(c, holder);
  c.db.prepare("UPDATE core_tasks SET state = 'held', holder = ? WHERE number = ?").run(holder, next.number);
  event(c, next, "task_claimed", "held", `${idOf(next.number)} claimed by ${holder}`);
  return renew(c, next);
}

const waitsForModel = (db: DatabaseSync, r: Row): boolean =>
  r.run === null && db.prepare(`SELECT 1 WHERE ${PAUSED}`).get() !== undefined && laneOutsideRuns(db, `job-${r.job}`) === AUTOPILOT;

/** The task a command is about, with its lease renewed; refused unless `holder` holds it, it is current and its run, if it has one, is running. */
export function heldTask(c: Change, taskId: string, holder: string): Task {
  const number = /^task-(\d+)$/.exec(taskId)?.[1];
  const r = number ? (c.db.prepare("SELECT * FROM core_tasks WHERE number = ?").get(Number(number)) as Row | undefined) : undefined;
  if (!r) throw new Refusal(`There is no task ${taskId}.`);
  const run = latestRun(c.db);
  const own = r.run === null ? null : `run-${r.run}`;
  const waiting = own === null ? waitsForModel(c.db, r) : run?.id === own && (run.status === "stopped" || run.paused !== null);
  const state: TaskState = !waiting && r.state === "held" && (r.expires_at as string) <= c.at ? "expired" : r.state;
  if (state === "held" && r.holder !== holder) throw new Refusal(`Task ${taskId} is held by ${r.holder}, not ${holder}.`);
  if (state !== "held") throw new Refusal(`Task ${taskId} is ${state} and no longer current. Ask next_task for one.`);
  if (own !== null && (run?.id !== own || run.status !== "running")) throw new Refusal(`Run ${own} is ${run?.id === own ? run.status : "closed"}, not running.`);
  return renew(c, r);
}

/** Closes a held task with what its holder reported. */
export function reportTask(c: Change, task: Task, to: "done" | "failed", reason: string): void {
  const r = c.db.prepare("SELECT * FROM core_tasks WHERE number = ?").get(Number(task.id.slice(5))) as Row;
  close(c, r, to, "task_reported", `${task.id}: ${reason}`);
}
