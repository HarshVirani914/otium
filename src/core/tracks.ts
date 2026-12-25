// How far each application got: found, written, sent, arrived, answered, when, and where it stands
// now, from the ledger, the pipeline's record and the mail. "Arrived" is said only with proof: the
// confirmation page, the employer's mail or their answer. Reads only; it moves no job.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { attemptOf, proofLevelOf } from "./attempts.ts";
import { eventsOf } from "./events.ts";
import { openQuestions, openQuestionShape } from "../applying/questions.ts";
import { applicationShape, APPLICATION_STATUSES, dueOf, ledgerJobs, type LedgerJob, type Reminders } from "./ledger.ts";
import { ASKED, WORKED, type Lane } from "./lanes.ts";
import { REPLY_CLASSES, type ReplyClass } from "../replies/classify.ts";
import { STAGES, STATES, type Stage, type State } from "./stages.ts";

export const STANDINGS = ["needs_you", "in_progress", "no_proof", "arrived", "answered", "over", "skipped"] as const;
export type Standing = (typeof STANDINGS)[number];

const stepShape = z.strictObject({
  done: z.boolean(),
  /** When; null when it did not happen, or when nobody recorded it. */
  at: z.string().nullable(),
});
type Step = z.infer<typeof stepShape>;

export const trackShape = applicationShape.extend({
  /** `over` is one the user withdrew or gave up on; `no_proof` one that went out, on the word of a click or of the user. */
  standing: z.enum(STANDINGS),
  steps: z.strictObject({ found: stepShape, written: stepShape, sent: stepShape, arrived: stepShape, answered: stepShape }),
  /** Since when it stands there. */
  since: z.string(),
  /** Asked for by hand, one job at a time. */
  asked: z.boolean(),
  /** Why it waits, tries again or was skipped, and the stage it stopped at. */
  why: z.string().nullable(),
  stoppedAt: z.enum(STAGES).nullable(),
  /** The pipeline's own word for where the job is; null for one that never entered it. */
  state: z.enum(STATES).nullable(),
  /** What showed that it arrived, as the proof names it; null without a proof of Otium's own. */
  proofBy: z.string().nullable(),
  /** Until when Otium looks for the confirmation mail of one that has no proof; null when it does not. */
  watchedUntil: z.string().nullable(),
  /** What a form asks that only the user can answer. */
  questions: z.array(openQuestionShape),
  /** How many of the posting's keywords the CV covers; null when it was not written by Otium's writer. */
  keywords: z.strictObject({ covered: z.number(), asked: z.number() }).nullable(),
  /** The employer's newest mail about it, without its text. */
  reply: z.strictObject({ class: z.enum(REPLY_CLASSES), from: z.string(), receivedAt: z.string() }).nullable(),
});
export type Track = z.infer<typeof trackShape>;

const ANSWERED: readonly string[] = ["Replied", "Interviewing", "Offer", "Rejected"];
const OVER: readonly string[] = ["Ghosted", "Withdrawn"];
const isApplication = (job: LedgerJob): boolean => (APPLICATION_STATUSES as readonly string[]).includes(job.status);
/** The events that move a job, as opposed to those that keep a note on it. */
const MOVES = /^job_(moved|parked|unconfirmed|skipped|dropped|handed_back|retried)$/;

type Row = { state: State; stopped_at: Stage | null; why: string | null };
type Mail = { class: ReplyClass; from: string; receivedAt: string };

function standingOf(job: LedgerJob, row: Row | undefined, proven: boolean): Standing {
  if (row?.state === "needs_you") return "needs_you";
  if (ANSWERED.includes(job.status)) return "answered";
  if (OVER.includes(job.status)) return "over";
  if (isApplication(job)) return proven ? "arrived" : "no_proof";
  if (row === undefined || row.state === "skipped" || row.state === "closed") return "skipped";
  return "in_progress";
}

/** Whether the list has it: what was applied to, passed on, or chosen to be worked on. A posting that was only scored never was. */
function listed(job: LedgerJob, row: Row | undefined): boolean {
  if (isApplication(job)) return true;
  if (row === undefined) return job.status === "Skipped";
  return STAGES.indexOf(row.stopped_at ?? (row.state as Stage)) >= STAGES.indexOf("selected");
}

const step = (done: boolean, at: string | null | undefined = null): Step => ({ done, at: done ? (at ?? null) : null });
function mailsByJob(db: DatabaseSync): Map<number, Mail[]> {
  const rows = db.prepare("SELECT job, class, sender, received_at FROM core_replies WHERE job IS NOT NULL ORDER BY received_at").all() as { job: number; class: ReplyClass; sender: string; received_at: string }[];
  const mails = new Map<number, Mail[]>();
  for (const r of rows) mails.set(r.job, [...(mails.get(r.job) ?? []), { class: r.class, from: r.sender, receivedAt: r.received_at }]);
  return mails;
}

/** Every application and every job taken up for one, the one that changed last first. `watchHours` is how long a confirmation is waited for. */
export function tracks(db: DatabaseSync, reminders: Reminders, watchHours: number): Track[] {
  const rows = new Map((db.prepare("SELECT number, state, stopped_at, why FROM core_jobs").all() as (Row & { number: number })[]).map((r) => [r.number, r]));
  const lanes = new Map((db.prepare(`SELECT job, lane FROM ${WORKED}`).all() as { job: number; lane: Lane }[]).map((r) => [r.job, r.lane]));
  const passes = db.prepare("SELECT stage, produced, at FROM core_job_passes WHERE number = ? AND stage IN ('sourced', 'tailored', 'applied') ORDER BY id");
  const mails = mailsByJob(db);
  return ledgerJobs(db)
    .filter((job) => listed(job, rows.get(Number(job.id.slice(4)))))
    .map((job): Track => {
      const number = Number(job.id.slice(4));
      const row = rows.get(number);
      const attempt = attemptOf(db, job.id);
      const passed = passes.all(number) as { stage: Stage; produced: string; at: string }[];
      const written = passed.findLast((p) => p.stage === "tailored");
      // An entry taken over from an earlier store got its status with the import: that time says nothing of the application.
      const own = job.origins.some((o) => o.source === "manual" || o.source === "sourcing");
      const events = eventsOf(db, { kind: "job", id: job.id }).filter((e) => own || e.at !== job.addedAt);
      const became = (statuses: readonly string[]) => events.findLast((e) => e.kind === "job_status_changed" && statuses.includes(e.change.to ?? ""))?.at;
      const mail = mails.get(number) ?? [];
      const confirmed = mail.find((m) => m.class === "confirmation")?.receivedAt;
      const proofLevel = proofLevelOf(attempt.proof);
      const standing = standingOf(job, row, proofLevel !== null || confirmed !== undefined);
      const answered = standing === "answered";
      const sent = isApplication(job) || attempt.submitClickedAt !== null;
      const steps = {
        found: step(true, passed.find((p) => p.stage === "sourced")?.at ?? (own ? job.addedAt : null)),
        written: step(sent || written !== undefined, written?.at),
        sent: step(sent, attempt.submitClickedAt ?? became(["Submitted", "Applied"]) ?? (own ? job.addedAt : null)),
        // An answer proves it too: they read it.
        arrived: step(answered || proofLevel !== null || confirmed !== undefined, attempt.proof ? (attempt.proof.mail?.receivedAt ?? passed.find((p) => p.stage === "applied")?.at) : confirmed),
        answered: step(answered, became(ANSWERED)),
      };
      const moved = events.findLast((e) => MOVES.test(e.kind))?.at;
      const since = { needs_you: moved, in_progress: moved, skipped: moved, no_proof: steps.sent.at, arrived: steps.arrived.at ?? steps.sent.at, answered: steps.answered.at, over: became(OVER) }[standing];
      const keywords = (written ? (JSON.parse(written.produced) as { written?: { keywords?: { asked: string[]; found: string[] } } }) : {}).written?.keywords;
      return {
        ...job,
        due: isApplication(job) ? dueOf(db, job, reminders) : [],
        proofLevel,
        standing,
        steps,
        since: since ?? job.updatedAt,
        asked: lanes.get(number) === ASKED,
        why: row?.why ?? null,
        stoppedAt: row?.stopped_at ?? null,
        state: row?.state ?? null,
        proofBy: attempt.proof?.by ?? null,
        watchedUntil: row?.state === "unconfirmed" && attempt.submitClickedAt ? new Date(Date.parse(attempt.submitClickedAt) + watchHours * 3_600_000).toISOString() : null,
        questions: row?.state === "needs_you" ? openQuestions(db, job.id) : [],
        keywords: keywords && keywords.asked.length > 0 ? { covered: keywords.found.length, asked: keywords.asked.length } : null,
        reply: mail.findLast((m) => m.class !== "confirmation") ?? null,
      };
    })
    .sort((a, b) => b.since.localeCompare(a.since) || Number(b.id.slice(4)) - Number(a.id.slice(4)));
}
