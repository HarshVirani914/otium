// Autopilot as it stands: its switch, the jobs it took from the job list, what it waits for and how
// much of the daily number is used. Owns the switch's row and these readings of it; taking jobs and
// switching are autopilot.ts's, and what an application goes through is the stages'.

import type { DatabaseSync } from "node:sqlite";

import type { PipelineConfig, Weekday } from "../pacing/config.ts";
import { offWords, PARTS } from "../settings/parts.ts";
import { AUTOPILOT } from "./lanes.ts";
import type { State } from "./stages.ts";

export interface Autopilot {
  on: boolean;
  /** Everything up to Submit, and never Submit. */
  practice: boolean;
  /** Since when a round the user asked for is worked, with the switch on or off; null when none is. */
  nowSince: string | null;
  /** Why it waits for the model; null when it does not. */
  paused: string | null;
  /** What tailoring or applying lacks, as last checked; null when nothing. */
  lacking: string | null;
  /** When the user first said yes or no to switching it on. */
  answeredAt: string | null;
  changedAt: string | null;
}

export function autopilotOf(db: DatabaseSync): Autopilot {
  const r = db.prepare("SELECT * FROM autopilot").get() as { is_on: number; practice: number } & Record<"now_since" | "paused" | "lacking" | "answered_at" | "changed_at", string | null>;
  return { on: r.is_on === 1, practice: r.practice === 1, nowSince: r.now_since, paused: r.paused, lacking: r.lacking, answeredAt: r.answered_at, changedAt: r.changed_at };
}

/** Whether it is on, or a round the user asked for is worked. */
export function isWorking(db: DatabaseSync): boolean {
  const { on, nowSince } = autopilotOf(db);
  return on || nowSince !== null;
}

/** Changes the switch's row; call it inside the transaction that records why. */
export function keepAutopilot(db: DatabaseSync, a: Autopilot): void {
  db.prepare("UPDATE autopilot SET is_on = ?, practice = ?, now_since = ?, paused = ?, lacking = ?, answered_at = ?, changed_at = ?").run(Number(a.on), Number(a.practice), a.nowSince, a.paused, a.lacking, a.answeredAt, a.changedAt);
}

const DAY_MS = 86_400_000;
const DAY_NAMES: Record<Weekday, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

/** The day of the week and the hour in the user's time zone. */
export function localTime(at: string, timezone: string): { day: Weekday; hour: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at));
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return { day: part("weekday").toLowerCase() as Weekday, hour: Number(part("hour")) };
}

/** A job Autopilot took. */
export interface Taken {
  job: string;
  /** Its number in the job list; null for a job of an earlier run, which had no list. */
  found: number | null;
  /** The saved search it was taken for; null for a job of an earlier run. */
  search: string | null;
  score: number | null;
  takenAt: string;
  state: State;
  /** When its application was sent; null before that. */
  sentAt: string | null;
  /** Everything was done up to Submit in practice mode, and not since for real. */
  rehearsed: boolean;
  /** It retries by itself only once something is fixed. */
  stuck: boolean;
}

/** Every job it took, the newest first. */
export function takenJobs(db: DatabaseSync): Taken[] {
  const rows = db
    .prepare(
      `SELECT a.job, a.found, a.search, a.score, a.taken_at, j.state, j.retry_at, json_extract(p.attempt, '$.dryRun') AS dry,
              COALESCE(json_extract(p.attempt, '$.submitClickedAt'), (SELECT max(s.at) FROM core_job_passes s WHERE s.number = a.job AND s.stage = 'applied')) AS sent
       FROM autopilot_jobs a JOIN core_jobs j ON j.number = a.job LEFT JOIN core_applications p ON p.job = a.job
       ORDER BY a.number DESC`,
    )
    .all() as { job: number; found: number | null; search: string | null; score: number | null; taken_at: string; state: State; retry_at: string | null; dry: string | null; sent: string | null }[];
  return rows.map((r) => ({
    job: `job-${r.job}`,
    found: r.found,
    search: r.search,
    score: r.score,
    takenAt: r.taken_at,
    state: r.state,
    sentAt: r.sent,
    rehearsed: r.dry === AUTOPILOT && r.sent === null && r.state === "staged",
    stuck: r.state === "retrying" && r.retry_at === null,
  }));
}

/** The states a job no longer goes on from by itself. */
const ENDED: readonly State[] = ["applied", "unconfirmed", "closed", "skipped", "needs_you"];

/** The jobs it still works on; a rehearsed one has nothing left to do while practice is on. */
export function underWay(db: DatabaseSync): Taken[] {
  const { practice } = autopilotOf(db);
  return takenJobs(db).filter((t) => !ENDED.includes(t.state) && !(practice && t.rehearsed));
}

export const since = (at: string): string => new Date(Date.parse(at) - DAY_MS).toISOString();

/** When each application of the last 24 hours was sent, those asked for by hand not counted, the oldest first. */
const sentLately = (db: DatabaseSync, at: string): string[] => takenJobs(db).flatMap((t) => (t.sentAt !== null && t.sentAt > since(at) ? [t.sentAt] : [])).sort();

/** When each application of the last 24 hours was sent, Autopilot's and those asked for by hand, the oldest first. */
export function allSentLately(db: DatabaseSync, at: string): string[] {
  const rows = db
    .prepare(
      `SELECT sent FROM (
         SELECT COALESCE(json_extract(p.attempt, '$.submitClickedAt'), (SELECT max(s.at) FROM core_job_passes s WHERE s.number = j.number AND s.stage = 'applied')) AS sent
         FROM core_jobs j LEFT JOIN core_applications p ON p.job = j.number)
       WHERE sent > ? ORDER BY sent`,
    )
    .all(since(at)) as { sent: string }[];
  return rows.map((r) => r.sent);
}

/**
 * What of the daily number is used, in all and by saved search: what was sent in the last 24
 * hours and what is under way, so that no 24 hours can hold more. A job that was rehearsed or
 * needs the user counts for a day; one that ended unsent gives its place back.
 */
export function usedToday(db: DatabaseSync, at: string): { all: number; /** How many of them were sent; the others hold their place. */ sent: number; bySearch: Map<string, number> } {
  const from = since(at);
  const working = new Set(underWay(db).map((t) => t.job));
  const own = takenJobs(db).filter((t) => (t.sentAt !== null ? t.sentAt > from : working.has(t.job) || ((t.rehearsed || t.state === "needs_you") && t.takenAt > from)));
  const bySearch = new Map<string, number>();
  for (const t of own) if (t.search !== null) bySearch.set(t.search, (bySearch.get(t.search) ?? 0) + 1);
  return { all: own.length, sent: own.filter((t) => t.sentAt !== null).length, bySearch };
}

/** What keeps Autopilot from taking or moving any job, whatever it has done today; null when nothing does. */
export function holdsBack(db: DatabaseSync, pacing: Pick<PipelineConfig, "autopilot" | "parts" | "timezone">, at: string): string | null {
  const a = autopilotOf(db);
  if (!a.on && a.nowSince === null) return "Autopilot is off.";
  const off = PARTS.filter((part) => !pacing.parts[part]).map(offWords);
  if (off.length > 0) return off.map(({ what, fix }) => `${what} ${fix}`).join(" ");
  if (a.paused !== null) return a.paused;
  const { day } = localTime(at, pacing.timezone);
  if (a.nowSince === null && !pacing.autopilot.days.includes(day)) return `${DAY_NAMES[day]} is switched off for Autopilot; it goes on the next day that is on.`;
  return null;
}

/** Why Autopilot moves nothing now, in words for the user; null when it may. An application whose Submit was clicked is finished all the same. */
export function waitsFor(db: DatabaseSync, pacing: Pick<PipelineConfig, "autopilot" | "parts" | "timezone">, at: string): string | null {
  const held = holdsBack(db, pacing, at) ?? autopilotOf(db).lacking;
  if (held !== null) return held;
  const sent = sentLately(db, at);
  const { daily } = pacing.autopilot;
  if (sent.length < daily) return null;
  // Enough of the oldest have to be a day old for the count to fall below the number.
  const next = new Date(Date.parse(sent[sent.length - daily] as string) + DAY_MS).toISOString();
  return `${sent.length} of ${daily} applications of the last 24 hours are sent; the next can go out from ${next}.`;
}
