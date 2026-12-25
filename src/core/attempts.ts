// What applying to a job recorded: the pages counted, the clearance and the click on Submit, every value written
// into the form and the proof. It outlives a task, so a clicked Submit is never forgotten.
// Owns the record's shape; moves no job.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { VALUE_SOURCES } from "../answers/resolve.ts";
import { type LeftTab } from "./change.ts";

export const answerShape = z.strictObject({
  field: z.string(),
  value: z.string(),
  required: z.boolean(),
  source: z.enum(VALUE_SOURCES),
  /** The entry, profile field or text the value rests on. */
  ref: z.string(),
  confidence: z.number(),
  /** What the source says, where the pipeline can look it up, and whether the written value equals it. */
  resolved: z.string().nullable(),
  matchesResolved: z.boolean().nullable(),
});
export type Answered = z.infer<typeof answerShape>;

export const proofShape = z.strictObject({
  /** How sure the proof is (src/applying/proof.ts); absent on proof recorded before levels existed. */
  level: z.enum(["strong", "medium"]).optional(),
  /** What showed success: url, page-state, page-text, status-list or mail. */
  by: z.string(),
  /** What it said: the confirmation phrase, the status line, or the mail's confirming line. */
  evidence: z.string().optional(),
  /** The page after Submit; empty for a confirmation mail that came later. */
  url: z.string(),
  screenshot: z.string().nullable(),
  page: z.string().nullable(),
  mail: z.strictObject({ id: z.string(), from: z.string(), receivedAt: z.string() }).nullable(),
});
export type Proof = z.infer<typeof proofShape>;

/** A proof's level; proof recorded before levels existed is read by how it was taken (wording was the only medium kind). */
export function proofLevelOf(proof: Proof | null): "strong" | "medium" | null {
  if (proof === null) return null;
  return proof.level ?? (proof.by === "page-text" ? "medium" : "strong");
}

export interface Attempt {
  /** The task the counted pages belong to; another task counts afresh. */
  task: string;
  steps: string[];
  /** The address of the form the task was handed out with, and the browser session that opened it: the task's own agent. */
  formUrl: string | null;
  session: string | null;
  /** When ready_to_submit cleared the job, and the snapshot ref of the Submit control it named. */
  clearedAt: string | null;
  submitRef: string | null;
  /** The page the agent was on when it was cleared; null when the browser proxy had not seen one. */
  clearedPage: string | null;
  /** The browser session it was cleared in, the only one whose click may send it. */
  clearedSession: string | null;
  /** When the browser proxy sent the click on that control to the browser; recorded before it is sent. */
  submitClickedAt: string | null;
  /** The page the click was sent on: a second click on the same control there is refused. */
  submitPage: string | null;
  /** Set when it stopped before Submit: `autopilot` in practice mode, or the dry run of an earlier version. */
  dryRun: string | null;
  proof: Proof | null;
  answers: Answered[];
  /** The required questions the answer bank lacked when asked. */
  unanswered: string[];
  /** What the page offered to choose from for an unanswered question, by the question. */
  options: Record<string, string[]>;
  /** What the user answered for this job only; it never enters the bank. */
  givenOnce: { question: string; answer: string }[];
  /** The tab left open for the user while the job needs them at applying; null when none was recorded. */
  leftTab: LeftTab | null;
}

const NONE: Attempt = { task: "", steps: [], formUrl: null, session: null, clearedAt: null, submitRef: null, clearedPage: null, clearedSession: null, submitClickedAt: null, submitPage: null, dryRun: null, proof: null, answers: [], unanswered: [], options: {}, givenOnce: [], leftTab: null };

/** What is recorded for a job, empty before anything is. */
export function attemptOf(db: DatabaseSync, jobId: string): Attempt {
  const row = db.prepare("SELECT attempt FROM core_applications WHERE job = ? ORDER BY run DESC LIMIT 1").get(Number(jobId.slice(4))) as { attempt: string | null } | undefined;
  return row?.attempt ? { ...NONE, ...(JSON.parse(row.attempt) as Partial<Attempt>) } : NONE;
}

/** How sure the proof kept of a job is; null when there is none. */
export const proofLevelIn = (db: DatabaseSync) => (jobId: string): "strong" | "medium" | null => proofLevelOf(attemptOf(db, jobId).proof);

export function keepAttempt(db: DatabaseSync, jobId: string, attempt: Attempt): void {
  db.prepare("UPDATE core_applications SET attempt = ? WHERE job = ?").run(JSON.stringify(attempt), Number(jobId.slice(4)));
}
