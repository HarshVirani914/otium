// A job's way through the pipeline: its stages, its side states, the one table of allowed
// moves, what each stage took in and produced, and the user's skip, retry, drop and hand
// back. Every move changes the job, its ledger status and the event log together. Owns the
// job tables; it does none of a stage's work.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import type { TrackerStatus } from "./statuses.ts";
import { LEFT_TAB_STAGES, recordLeftTab } from "./left-tabs.ts";
import { answerShape, attemptOf, proofShape } from "./attempts.ts";
import { leftTabShape } from "./change.ts";
import { eventShape, eventsOf, appendEvent } from "./events.ts";
import { addFromSource, jobShape, ledgerJob, setChannel, setStatus, type Name } from "./ledger.ts";
import { Refusal } from "./refusal.ts";
import { closeFound } from "../search/job-list.ts";
import type { Change } from "./change.ts";
import { syncTask } from "./tasks.ts";

/** The stages in order; a job's state is the last one it reached. */
export const STAGES = ["sourced", "scored", "selected", "checked_open", "tailored", "gated", "staged", "applying", "applied"] as const;
export type Stage = (typeof STAGES)[number];
export const SIDE_STATES = ["needs_you", "retrying", "unconfirmed", "closed", "skipped"] as const;
type SideState = (typeof SIDE_STATES)[number];
/** The side states any stage may move to; unconfirmed is only for a job whose Submit was clicked. */
const ASIDE = ["needs_you", "retrying", "closed", "skipped"] as const;
export const STATES = [...STAGES, ...SIDE_STATES] as const;
export type State = (typeof STATES)[number];

/**
 * Every allowed move. A job that waits (needs you, retrying) may also go back to the stage
 * where it stopped, and only there. Applied, closed and skipped are final. A job goes back
 * from applying to staged when an attempt is abandoned before anything was sent, and to
 * unconfirmed when Submit was clicked but nothing proves the application went out.
 */
const MOVES: Readonly<Record<State, readonly State[]>> = {
  sourced: ["scored", ...ASIDE],
  scored: ["selected", ...ASIDE],
  selected: ["checked_open", ...ASIDE],
  checked_open: ["tailored", ...ASIDE],
  tailored: ["gated", ...ASIDE],
  gated: ["staged", ...ASIDE],
  staged: ["applying", ...ASIDE],
  applying: ["applied", "staged", "unconfirmed", ...ASIDE],
  applied: [],
  needs_you: ["retrying", "closed", "skipped"],
  retrying: ["needs_you", "closed", "skipped"],
  // Never back to applying: it may have been sent. Its confirmation mail makes it applied.
  unconfirmed: ["applied", "needs_you", "closed", "skipped"],
  closed: [],
  skipped: [],
};

export const DROP_CAUSES = ["other", "already_applied", "posting_closed", "no_way_to_apply", "duplicate"] as const;
export type DropCause = (typeof DROP_CAUSES)[number];

const progressShape = z.strictObject({
  state: z.enum(STATES),
  /** The stage a job that left the stages was at. */
  stoppedAt: z.enum(STAGES).nullable(),
  /** Why it left them, or what it waits for. */
  why: z.string().nullable(),
  cause: z.enum(DROP_CAUSES).nullable(),
});
type Progress = z.infer<typeof progressShape>;

const passShape = z.strictObject({ stage: z.enum(STAGES), tookIn: z.record(z.string(), z.unknown()), produced: z.record(z.string(), z.unknown()), at: z.string() });

export const recordShape = z.strictObject({
  job: jobShape,
  /** Null for a ledger entry that never entered the stages, such as an application made by hand. */
  progress: progressShape.nullable(),
  stages: z.array(passShape),
  /** What applying to it recorded; null before an application was written. */
  application: z.strictObject({ submitClickedAt: z.string().nullable(), proof: proofShape.nullable(), answers: z.array(answerShape), leftTab: leftTabShape.nullable() }).nullable(),
  events: z.array(eventShape),
});
export type JobRecord = z.infer<typeof recordShape>;

export interface Pass {
  tookIn?: Record<string, unknown>;
  produced?: Record<string, unknown>;
}

type Row = { state: State; stopped_at: Stage | null; why: string | null; cause: DropCause | null };

const numberOf = (id: string): number => Number(id.slice(4));

function progressOf(db: DatabaseSync, id: string): Progress | null {
  const row = db.prepare("SELECT state, stopped_at, why, cause FROM core_jobs WHERE number = ?").get(numberOf(id)) as Row | undefined;
  return row ? { state: row.state, stoppedAt: row.stopped_at, why: row.why, cause: row.cause } : null;
}

/** A job's ledger entry, where it stands, every stage it passed and every event on it; refused for an unknown id. */
export function jobRecord(db: DatabaseSync, id: string): JobRecord {
  const job = ledgerJob(db, id);
  const rows = db.prepare("SELECT stage, took_in, produced, at FROM core_job_passes WHERE number = ? ORDER BY id").all(numberOf(id)) as Record<string, string>[];
  const stages = rows.map((r) => passShape.parse({ stage: r["stage"], tookIn: JSON.parse(r["took_in"] as string), produced: JSON.parse(r["produced"] as string), at: r["at"] }));
  const written = db.prepare("SELECT 1 FROM core_applications WHERE job = ?").get(numberOf(id)) !== undefined;
  const { submitClickedAt, proof, answers, leftTab } = attemptOf(db, id);
  return { job, progress: progressOf(db, id), stages, application: written ? { submitClickedAt, proof, answers, leftTab } : null, events: eventsOf(db, { kind: "job", id }) };
}

/** The state of a job; null for a ledger entry that never entered the stages. */
export const stateOf = (db: DatabaseSync, id: string): State | null => progressOf(db, id)?.state ?? null;

/** Where a job in the pipeline stands; refused for an unknown id or an entry outside it. */
function standing(db: DatabaseSync, id: string): Progress {
  const job = ledgerJob(db, id);
  const progress = progressOf(db, id);
  if (!progress) throw new Refusal(`Job ${id} is not in the pipeline: the ledger has it as ${job.status}.`);
  return progress;
}

function ledgerStatus(state: State, stoppedAt: Stage | null): TrackerStatus {
  if (state === "needs_you") return "NeedsYou";
  // It may well have gone out, and nothing may apply to the role again.
  if (state === "unconfirmed") return "Submitted";
  if (state === "closed" || state === "skipped") return "Skipped";
  const stage = state === "retrying" ? (stoppedAt as Stage) : state;
  if (stage === "applied") return "Submitted";
  return STAGES.indexOf(stage) < STAGES.indexOf("tailored") ? "Evaluated" : "Drafting";
}

interface Move {
  kind: string;
  why?: string;
  cause?: DropCause;
  /** The ledger status, where the new state does not say it. */
  status?: TrackerStatus;
}

function record(c: Change, id: string, kind: string, from: State | null, to: State): void {
  appendEvent(c.db, { subject: { kind: "job", id }, kind, who: c.who, reason: c.reason, change: { from, to }, at: c.at });
}

/** The one way a job changes state; refused when the table does not allow the move. */
function move(c: Change, id: string, to: State, m: Move): void {
  const from = standing(c.db, id);
  const resumes = (from.state === "needs_you" || from.state === "retrying") && to === from.stoppedAt;
  if (!resumes && !MOVES[from.state].includes(to)) throw new Refusal(`Job ${id} is ${from.state}; it cannot become ${to}.`);
  const left = (SIDE_STATES as readonly State[]).includes(to);
  const stoppedAt = left ? (from.stoppedAt ?? (from.state as Stage)) : null;
  c.db
    .prepare("UPDATE core_jobs SET state = ?, stopped_at = ?, why = ?, cause = ?, retry_at = NULL WHERE number = ?")
    .run(to, stoppedAt, left ? (m.why ?? c.reason) : null, m.cause ?? null, numberOf(id));
  record(c, id, m.kind, from.state, to);
  setStatus(c, id, m.status ?? ledgerStatus(to, stoppedAt));
  syncTask(c, id);
}

function addPass(c: Change, id: string, stage: Stage, pass: Pass): void {
  c.db
    .prepare("INSERT INTO core_job_passes (number, stage, took_in, produced, at) VALUES (?, ?, ?, ?, ?)")
    .run(numberOf(id), stage, JSON.stringify(pass.tookIn ?? {}), JSON.stringify(pass.produced ?? {}), c.at);
}

/** Takes a sourced posting into the ledger and the first stage; refused when the ledger has the role. */
export function addSourced(c: Change, role: Name, pass: Pass): string {
  const id = addFromSource(c, role, ledgerStatus("sourced", null));
  c.db.prepare("INSERT INTO core_jobs (number, state) VALUES (?, 'sourced')").run(numberOf(id));
  record(c, id, "job_moved", null, "sourced");
  addPass(c, id, "sourced", pass);
  return id;
}

/** Records that a job reached its next stage, with what the work took in and produced. */
export function advance(c: Change, id: string, to: Stage, pass: Pass): void {
  move(c, id, to, { kind: "job_moved" });
  addPass(c, id, to, pass);
}

/** Records when the posting of a job was last known to take applications. */
export function markOpen(c: Change, id: string, at: string): void {
  c.db.prepare("UPDATE core_jobs SET open_at = ? WHERE number = ?").run(at, numberOf(id));
}

/** Puts a job whose attempt ended before anything was sent back to staged, with nothing recorded as passed. */
export function backToStaged(c: Change, id: string): void {
  move(c, id, "staged", { kind: "job_moved" });
}

/** Sets a job aside until the user acts or its cause is fixed; `why` says what it waits for. */
export function park(c: Change, id: string, as: "needs_you" | "retrying", why: string): void {
  move(c, id, as, { kind: "job_parked", why });
  // The page the agent leaves open is the user's to continue on, so it is remembered and kept from the agent.
  if (as === "needs_you" && LEFT_TAB_STAGES.includes(standing(c.db, id).stoppedAt as string)) recordLeftTab(c.db, id, c.tab?.() ?? null);
}

/** Sets aside a job whose Submit was clicked but nothing proves the application went out, to wait for its confirmation mail. */
export function parkUnconfirmed(c: Change, id: string, why: string): void {
  move(c, id, "unconfirmed", { kind: "job_unconfirmed", why });
}

/** Sends an unconfirmed job to the user: its confirmation did not come. (Its confirmation makes it applied with advance.) */
export function unconfirmedToUser(c: Change, id: string, why: string): void {
  if (standing(c.db, id).state !== "unconfirmed") throw new Refusal(`Job ${id} is not unconfirmed.`);
  move(c, id, "needs_you", { kind: "job_parked", why });
}

/**
 * Parks a job whose work at a stage failed, counting the failure against that stage.
 * `retryAt` gives, for the count so far, when the pipeline tries again by itself, or null
 * when it no longer does.
 */
export function parkFailed(c: Change, id: string, why: (failures: number) => string, retryAt: (failures: number) => string | null): void {
  const { state, stoppedAt } = standing(c.db, id);
  const stage = stoppedAt ?? (state as Stage);
  const row = c.db.prepare("SELECT failures, failed_at FROM core_jobs WHERE number = ?").get(numberOf(id)) as { failures: number; failed_at: string | null };
  const failures = (row.failed_at === stage ? row.failures : 0) + 1;
  const reason = why(failures);
  park({ ...c, reason }, id, "retrying", reason);
  c.db.prepare("UPDATE core_jobs SET failures = ?, failed_at = ?, retry_at = ? WHERE number = ?").run(failures, stage, retryAt(failures), numberOf(id));
}

export function skipJob(c: Change, id: string): void {
  move(c, id, "skipped", { kind: "job_skipped" });
}

/**
 * Ends a job for the reason given. A closed posting ends as closed. A role already applied
 * to is Applied in the ledger, so that nothing works on it again.
 */
export function dropJob(c: Change, id: string, cause: DropCause): void {
  const applied = cause === "already_applied";
  move(c, id, cause === "posting_closed" ? "closed" : "skipped", { kind: "job_dropped", cause, ...(applied ? { status: "Applied" as const } : {}) });
  if (applied) setChannel(c.db, id, "manual");
  if (cause === "posting_closed") closeFound(c.db, ledgerJob(c.db, id).url);
}

function resume(c: Change, id: string, from: SideState, kind: string, refused: string): void {
  const { state, stoppedAt } = standing(c.db, id);
  if (state !== from) throw new Refusal(`Job ${id} is ${state}, ${refused}`);
  move(c, id, stoppedAt as Stage, { kind });
}

/** Sends a retrying job on from the stage where it stopped, keeping count of its failures there. */
export function retryAgain(c: Change, id: string): void {
  resume(c, id, "retrying", "job_retried", "not retrying. Only a retrying job is retried; a job that needs the user is resumed with hand_back_job once they have done their part.");
}

/** Sends a retrying job on as if it had never failed: the user asked, or what it waited for is fixed. */
export function retryJob(c: Change, id: string): void {
  retryAgain(c, id);
  c.db.prepare("UPDATE core_jobs SET failures = 0 WHERE number = ?").run(numberOf(id));
}

/** How the why of a job the gate parked begins: hand back refuses such a job, and the dashboard lays its reasons out by it. */
export const GATE_PARKED = "the gate's checks failed: ";

/**
 * Gives a job that needed the user back to the pipeline, at the stage where it stopped. Refused
 * for a job the gate parked: handing it back would send what failed the checks unchanged.
 */
export function handBackJob(c: Change, id: string): void {
  const { state, stoppedAt, why } = standing(c.db, id);
  if (state === "needs_you" && stoppedAt === "gated" && why?.startsWith(GATE_PARKED)) {
    throw new Refusal(`Job ${id} failed the gate's checks, so it is not sent as it is. Apply yourself and drop it as already applied, or skip it.`);
  }
  resume(c, id, "needs_you", "job_handed_back", "not waiting for you. Only a job that needs you is handed back; a retrying job goes on with retry_job.");
  // The pages counted while following it were spent before the user helped.
  c.db.prepare("UPDATE core_routes SET pages = 0 WHERE job = ?").run(numberOf(id));
}

export const waitingShape = z.strictObject({ job: jobShape, stoppedAt: z.enum(STAGES), why: z.string() });

/** The jobs that wait for the user, the oldest first. */
export function jobsWaiting(db: DatabaseSync): z.infer<typeof waitingShape>[] {
  const rows = db.prepare("SELECT number, stopped_at, why FROM core_jobs WHERE state = 'needs_you' ORDER BY number").all() as (Row & { number: number })[];
  return rows.map((r) => waitingShape.parse({ job: ledgerJob(db, `job-${r.number}`), stoppedAt: r.stopped_at, why: r.why }));
}
