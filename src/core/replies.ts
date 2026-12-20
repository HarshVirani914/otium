// Employer replies read from the user's mailbox into the ledger: which application each mail
// answers, the status it moves it to, and the mails the user has to place. Owns the reply and
// mail tables; the matching and reading rules are the replies modules', and no mail's text is
// stored or returned. Only the process that has the mailbox reads it: elsewhere a read is asked for.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { NO_MAILBOX, type Mail, type MailSource } from "../accounts/mail.ts";
import { loadApplicationDetails } from "../answers/personal.ts";
import { fromSender, loadRunbook } from "../applying/runbook.ts";
import { loadPipelineConfig } from "../pacing/config.ts";
import { classifyReply, isAccountMail, REPLY_CLASSES, type ReplyClass } from "../replies/classify.ts";
import { namesJob, senderBelongs, type About } from "../replies/confirmation.ts";
import { domainNamesCompany, key, matchApplication, type Sent } from "../replies/match.ts";
import { Settings } from "../settings/store.ts";
import { transaction } from "./db.ts";
import { applications, appliedAt, keepFiles, keepNotes, ledgerJob, rivalsOf, setChannel, type LedgerJob, updateApplication } from "./ledger.ts";
import { attemptOf, keepAttempt, type Proof } from "./attempts.ts";
import { routeOf } from "./routes.ts";
import { advance, handBackJob, retryAgain, unconfirmedToUser } from "./stages.ts";
import { checkContext } from "./causes.ts";
import { Refusal } from "./refusal.ts";
import type { Change } from "./runs.ts";
import type { SourcingPlaces } from "./sourcing.ts";
import { systemOf } from "./system.ts";

/** The mailbox of the process that reads it, and sender addresses that override a runbook's. */
export interface Mailbox {
  source: MailSource | null;
  senders: Partial<Record<string, string[]>>;
  /** Reads mail as proof of a submission; absent, the model of the settings does. */
  judge?: (prompt: string) => Promise<string>;
}

/** How far back an application is still waited on for a reply. */
const WINDOW_DAYS = 90;
/** How long after a read the mailbox is read again unasked. */
const EVERY_MS = 30 * 60_000;

const OUTCOMES = ["applied", "noted", "to_confirm", "confirmed", "dismissed"] as const;

export const replyShape = z.strictObject({
  id: z.string(),
  receivedAt: z.string(),
  from: z.string(),
  class: z.enum(REPLY_CLASSES),
  /** The application it answers; null while the user has to say. */
  job: z.string().nullable(),
  /** The applications it may answer, when the user has to say. */
  candidates: z.array(z.strictObject({ id: z.string(), company: z.string(), role: z.string() })),
  outcome: z.enum(OUTCOMES),
});
export type CoreReply = z.infer<typeof replyShape>;

export const mailShape = z.strictObject({ requestedAt: z.string().nullable(), readAt: z.string().nullable(), error: z.string().nullable() });

type Row = { id: string; received_at: string; sender: string; class: ReplyClass; job: number | null; candidates: string; outcome: CoreReply["outcome"] };

function toReply(db: DatabaseSync, row: Row): CoreReply {
  return {
    id: row.id,
    receivedAt: row.received_at,
    from: row.sender,
    class: row.class,
    job: row.job === null ? null : `job-${row.job}`,
    candidates: (JSON.parse(row.candidates) as string[]).map((id) => {
      const { company, role } = ledgerJob(db, id);
      return { id, company, role };
    }),
    outcome: row.outcome,
  };
}

/** Every reply read, the newest first. */
export function replies(db: DatabaseSync): CoreReply[] {
  return (db.prepare("SELECT * FROM core_replies ORDER BY received_at DESC, id").all() as Row[]).map((row) => toReply(db, row));
}

export function mailState(db: DatabaseSync): z.infer<typeof mailShape> {
  const row = db.prepare("SELECT requested_at, read_at, error FROM core_mail").get() as { requested_at: string | null; read_at: string | null; error: string | null } | undefined;
  return { requestedAt: row?.requested_at ?? null, readAt: row?.read_at ?? null, error: row?.error ?? null };
}

/** Asks the process that has the mailbox to read it now. */
export function askForMail(c: Change): void {
  c.db.prepare("INSERT INTO core_mail (one, requested_at) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET requested_at = excluded.requested_at").run(c.at);
}

const RANK: Partial<Record<string, number>> = { Submitted: 0, Applied: 0, Ghosted: 0, Replied: 1, Interviewing: 2, Offer: 3 };
const TARGET: Record<ReplyClass, "Replied" | "Interviewing" | "Rejected" | null> = { confirmation: null, other: "Replied", "interview-invite": "Interviewing", rejection: "Rejected" };

/**
 * Moves an application to what a mail says, never backwards: a closed application stays closed,
 * an offer is not undone by a mail, and a mail older than one already applied changes nothing.
 */
function move(c: Change, id: string, mail: { id: string; receivedAt: string; class: ReplyClass }): boolean {
  const to = TARGET[mail.class];
  const job = ledgerJob(c.db, id);
  const from = RANK[job.status];
  if (to === null || from === undefined) return false;
  if (to === "Rejected" ? job.status === "Offer" : (RANK[to] as number) <= from) return false;
  const newer = c.db.prepare("SELECT 1 FROM core_replies WHERE job = ? AND outcome IN ('applied', 'confirmed') AND received_at > ?").get(Number(id.slice(4)), mail.receivedAt);
  if (newer) return false;
  updateApplication({ ...c, reason: `mail ${mail.id}` }, id, { status: to });
  return true;
}

function record(db: DatabaseSync, mail: { id: string; from: string; receivedAt: string }, kind: ReplyClass, job: string | null, candidates: string[], outcome: CoreReply["outcome"]): void {
  db
    .prepare("INSERT OR IGNORE INTO core_replies (id, received_at, sender, class, job, candidates, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(mail.id, mail.receivedAt, mail.from, kind, job === null ? null : Number(job.slice(4)), JSON.stringify(candidates), outcome);
}

/** The ids of the mails that already prove an application: they are never opened again. */
export function proofMails(db: DatabaseSync): Set<string> {
  const ids = (db.prepare("SELECT id FROM core_replies WHERE outcome IN ('applied', 'confirmed')").all() as { id: string }[]).map((r) => r.id);
  for (const row of db.prepare("SELECT attempt FROM core_applications WHERE attempt IS NOT NULL").all() as { attempt: string }[]) {
    const id = (JSON.parse(row.attempt) as { proof?: { mail?: { id?: string } | null } | null }).proof?.mail?.id;
    if (id) ids.push(id);
  }
  return new Set(ids);
}

/** The ids of the mails the reader attached to an application, by the application's number. */
export const mailsOfJobs = (db: DatabaseSync): Map<string, number> =>
  new Map((db.prepare("SELECT id, job FROM core_replies WHERE job IS NOT NULL").all() as { id: string; job: number }[]).map((r) => [r.id, r.job]));

/** The reply to read and when it came; refused for a reply the core has not read. */
export function replyToRead(db: DatabaseSync, replyId: string): { reply: CoreReply; receivedAt: string } {
  const row = db.prepare("SELECT * FROM core_replies WHERE id = ?").get(replyId) as Row | undefined;
  if (!row) throw new Refusal(`There is no reply ${replyId}; list_replies names them.`);
  return { reply: toReply(db, row), receivedAt: row.received_at };
}

const TEXT_CAP = 6000;

/** Reads one mail's subject and text from the mailbox, none of it kept; refused when there is no mailbox or the mail is gone. */
export async function readReplyMail(places: SourcingPlaces & { mail?: Mailbox | undefined }, started: { reply: CoreReply; receivedAt: string }, now: Date): Promise<{ subject: string; text: string }> {
  const source = places.mail?.source;
  if (!source) throw new Refusal(NO_MAILBOX);
  const at = Date.parse(started.receivedAt);
  const addresses = addressesOf(places, now);
  if (addresses.length === 0) throw new Refusal("No address to read the mail from: set the portal account address, or the email in your profile.");
  for (const to of addresses) {
    try {
      const [mail] = await source.find({ to, since: new Date(at - 120_000), until: new Date(at + 120_000), from: () => true, skip: (id) => id !== started.reply.id });
      if (mail) return { subject: mail.subject, text: mail.text.slice(0, TEXT_CAP) };
    } catch {
      // An address the mailbox does not allow must not hide the others.
    }
  }
  throw new Refusal(`The mailbox no longer holds reply ${started.reply.id}.`);
}

/** Keeps the mail that proved an application as its reply. */
export function keepConfirmation(db: DatabaseSync, jobId: string, mail: { id: string; from: string; receivedAt: string }): void {
  record(db, mail, "confirmation", jobId, [], "noted");
}

/** Records on a sent application's entry where its files are, its fit verdict and, unless the user wrote a note, its proof. */
export function trackSent(c: Change, jobId: string, proof: Proof): void {
  const row = c.db.prepare("SELECT folder, fit FROM core_applications WHERE job = ? ORDER BY run DESC LIMIT 1").get(Number(jobId.slice(4))) as { folder: string; fit: string | null };
  const verdict = row.fit ? (JSON.parse(row.fit) as { verdict?: string }).verdict : undefined;
  keepFiles(c, jobId, { folder: `applications/${row.folder}`, verdict });
  setChannel(c.db, jobId, "autopilot");
  if (ledgerJob(c.db, jobId).notes === "") keepNotes(c, jobId, `Submitted by autopilot; proof: ${proof.screenshot ?? `confirmation mail from ${proof.mail?.from}`}`);
}

/** The jobs whose Submit was clicked and that nothing confirms yet: unconfirmed, or waiting for the user or another try. */
function unproven(db: DatabaseSync): { id: string; submittedAt: string; state: string }[] {
  const rows = db.prepare("SELECT number, state FROM core_jobs WHERE state IN ('unconfirmed', 'needs_you', 'retrying') AND stopped_at = 'applying'").all() as { number: number; state: string }[];
  return rows.flatMap((r) => {
    const { submitClickedAt, proof } = attemptOf(db, `job-${r.number}`);
    return submitClickedAt && !proof ? [{ id: `job-${r.number}`, submittedAt: submitClickedAt, state: r.state }] : [];
  });
}

/** Records a job nothing confirmed as applied, by the employer's mail (strong proof). False when it is not such a job. */
function confirm(c: Change, jobId: string, mail: { id: string; from: string; receivedAt: string; subject?: string }): boolean {
  const job = unproven(c.db).find((j) => j.id === jobId);
  if (!job) return false;
  const change: Change = { ...c, reason: `confirmation mail ${mail.id}` };
  const attempt = attemptOf(c.db, jobId);
  const proof: Proof = { level: "strong", by: "mail", ...(mail.subject ? { evidence: mail.subject } : {}), url: "", screenshot: null, page: null, mail: { id: mail.id, from: mail.from, receivedAt: mail.receivedAt } };
  keepAttempt(c.db, jobId, { ...attempt, proof });
  if (job.state === "retrying") retryAgain(change, jobId);
  else if (job.state === "needs_you") handBackJob(change, jobId);
  advance(change, jobId, "applied", { produced: { submitClickedAt: attempt.submitClickedAt, proof, answers: attempt.answers } });
  trackSent(c, jobId, proof);
  return true;
}

/** Places a reply the user was asked about on an application, or on none. Refused when it asks nothing. */
export function settleReply(c: Change, replyId: string, jobId: string | null): CoreReply {
  const row = c.db.prepare("SELECT * FROM core_replies WHERE id = ?").get(replyId) as Row | undefined;
  if (!row) throw new Refusal(`There is no reply ${replyId}.`);
  if (row.outcome !== "to_confirm") throw new Refusal(`Reply ${replyId} waits for nothing: it is ${row.outcome}.`);
  if (jobId !== null) {
    ledgerJob(c.db, jobId);
    const mail = { id: row.id, from: row.sender, receivedAt: row.received_at };
    if (row.class !== "confirmation" || !confirm(c, jobId, mail)) move(c, jobId, { ...mail, class: row.class });
  }
  c.db.prepare("UPDATE core_replies SET job = ?, outcome = ? WHERE id = ?").run(jobId === null ? null : Number(jobId.slice(4)), jobId === null ? "dismissed" : "confirmed", replyId);
  return toReply(c.db, c.db.prepare("SELECT * FROM core_replies WHERE id = ?").get(replyId) as Row);
}

/** The addresses employer mail is read from: the account address, the reserve and the user's own. */
export function addressesOf(places: SourcingPlaces, now: Date): string[] {
  const settings = Settings.open(places.dataDir);
  try {
    const { address, reserve } = loadPipelineConfig(settings).accounts;
    let own: unknown;
    try {
      own = (loadApplicationDetails(checkContext(places, now).paths.profilePath)["contact"] as { email?: unknown } | undefined)?.email;
    } catch {
      // No readable profile: only the account addresses.
    }
    const all = [address, reserve, own].filter((a): a is string => typeof a === "string" && a.includes("@")).map((a) => a.trim().toLowerCase());
    return [...new Set(all)];
  } finally {
    settings.close();
  }
}

type Waited = Sent & { job: LedgerJob; senders: string[]; unconfirmed: boolean; about: About };

function waited(db: DatabaseSync, places: SourcingPlaces, mailbox: Mailbox, now: Date): Waited[] {
  const runbooks = places.env["AUTOPILOT_RUNBOOKS"] || "runbooks";
  const earliest = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const expected = (job: LedgerJob, submittedAt: string, unconfirmed: boolean): Waited => {
    const url = routeOf(db, job.id)?.url ?? job.url;
    const system = url ? systemOf(runbooks, "", url) : "";
    const runbook = system ? loadRunbook(runbooks, system) : undefined;
    const senders = mailbox.senders[system] ?? runbook?.mailFrom ?? [];
    const about: About = { company: job.company, role: job.role, applyUrl: url, senders, hosts: runbook?.hosts ?? [], rivals: unconfirmed ? rivalsOf(db, job.id, submittedAt) : [] };
    return { runId: "core", jobId: job.id, company: job.company, role: job.role, applyUrl: url, submittedAt, job, senders, unconfirmed, about };
  };
  const waiting = unproven(db);
  const unsure = new Set(waiting.map((j) => j.id));
  // An unconfirmed job is Submitted in the ledger too; it is read as unconfirmed, once.
  const sent = applications(db, { today: now.toISOString().slice(0, 10), followUpDays: 1 })
    .filter((job) => RANK[job.status] !== undefined && !unsure.has(job.id))
    .map((job) => expected(job, appliedAt(db, job), false));
  return [...sent, ...waiting.map((j) => expected(ledgerJob(db, j.id), j.submittedAt, true))]
    .filter((a) => a.submittedAt >= earliest)
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}

async function fetchMail(db: DatabaseSync, mailbox: Mailbox, sent: Waited[], addresses: string[], now: Date): Promise<Mail[]> {
  const first = sent[0];
  if (!first) return [];
  if (!mailbox.source) throw new Refusal(NO_MAILBOX);
  if (addresses.length === 0) throw new Refusal("No address to read replies for: set the portal account address, or the email in your profile.");
  const seen = db.prepare("SELECT 1 FROM core_replies WHERE id = ?");
  const mails: Mail[] = [];
  let failure: unknown = null;
  let readable = 0;
  for (const to of addresses) {
    try {
      mails.push(
        ...(await mailbox.source.find({
          to,
          since: new Date(first.submittedAt),
          until: now,
          from: (address) => sent.some((a) => fromSender(a.senders, address) || domainNamesCompany(address, a.company)),
          skip: (id) => seen.get(id) !== undefined,
        })),
      );
      readable++;
    } catch (error) {
      // One address the mailbox does not allow must not hide the others.
      failure ??= error;
    }
  }
  if (readable === 0) throw failure;
  return mails.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id));
}

function take(c: Change, sent: Waited[], mail: Mail): void {
  // A portal's account mail comes before any application there, and its sender's name can hold another company's.
  if (isAccountMail(mail.subject)) return record(c.db, mail, "other", null, [], "noted");
  const { class: kind, conflict } = classifyReply(mail.subject, mail.text);
  const match = matchApplication(sent, new Map(sent.map((a) => [key(a), a.senders])), mail);
  const among = match.app ? [match.app] : (match.among ?? []);
  // A mail that reads two ways, or fits several applications, is the user's to place.
  if (conflict || match.ambiguous) return record(c.db, mail, kind, null, among.map((a) => a.jobId), among.length > 0 ? "to_confirm" : "noted");
  if (!match.app) return record(c.db, mail, kind, null, [], "noted");
  // A mail about an application nothing confirmed yet decides no tracker status: only its confirmation records it,
  // by the same rules as a confirmation mail at Submit (src/replies/confirmation.ts): after the click, from the
  // employer or its system, naming the job.
  const waiting = sent.find((a) => a.jobId === match.app?.jobId);
  const proves = waiting !== undefined && kind === "confirmation" && mail.receivedAt >= waiting.submittedAt && senderBelongs(mail.from, waiting.about) && namesJob(mail, waiting.about);
  const moved = waiting?.unconfirmed ? proves && confirm(c, match.app.jobId, mail) : move(c, match.app.jobId, { id: mail.id, receivedAt: mail.receivedAt, class: kind });
  record(c.db, mail, kind, match.app.jobId, [], moved ? "applied" : "noted");
}

/** Reads the mailbox when a read was asked for or the last one is old; a failure is kept to show the user. */
export async function readMailWhenDue(db: DatabaseSync, places: SourcingPlaces, mailbox: Mailbox | undefined, now: () => Date): Promise<void> {
  if (!mailbox) return;
  const state = mailState(db);
  const at = now();
  const asked = state.requestedAt !== null && (state.readAt === null || state.requestedAt > state.readAt);
  const every = hasUnconfirmed(db) ? Math.min(EVERY_MS, unconfirmedConfig(places).recheckMinutes * 60_000) : EVERY_MS;
  const old = mailbox.source !== null && (state.readAt === null || at.getTime() - Date.parse(state.readAt) >= every);
  if (!asked && !old) return;
  let error: string | null = null;
  try {
    const sent = waited(db, places, mailbox, at);
    const mails = await fetchMail(db, mailbox, sent, addressesOf(places, at), at);
    transaction(db, () => {
      const change: Change = { db, who: "pipeline", reason: "", at: now().toISOString() };
      for (const mail of mails) take(change, sent, mail);
    });
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }
  db.prepare("INSERT INTO core_mail (one, read_at, error) VALUES (1, ?, ?) ON CONFLICT (one) DO UPDATE SET read_at = excluded.read_at, error = excluded.error").run(at.toISOString(), error);
}

const hasUnconfirmed = (db: DatabaseSync): boolean => db.prepare("SELECT 1 FROM core_jobs WHERE state = 'unconfirmed' LIMIT 1").get() !== undefined;

function unconfirmedConfig(places: SourcingPlaces): { recheckMinutes: number; windowHours: number } {
  const settings = Settings.open(places.dataDir);
  try {
    return loadPipelineConfig(settings).unconfirmed;
  } finally {
    settings.close();
  }
}

/**
 * Sends to the user every unconfirmed job whose confirmation did not come within the window
 * (pipeline.unconfirmed.window_hours) after its Submit click.
 */
export function expireUnconfirmed(db: DatabaseSync, places: SourcingPlaces, now: () => Date): void {
  if (!hasUnconfirmed(db)) return;
  const { windowHours } = unconfirmedConfig(places);
  const at = now();
  const due = unproven(db).filter((j) => j.state === "unconfirmed" && at.getTime() - Date.parse(j.submittedAt) >= windowHours * 3_600_000);
  if (due.length === 0) return;
  transaction(db, () => {
    const why = `Submitted, no confirmation after ${windowHours} h: check your mail or the employer's portal`;
    for (const j of due) unconfirmedToUser({ db, who: "pipeline", reason: why, at: at.toISOString() }, j.id, why);
  });
}
