// The applications the user asked for by hand, in the order they are worked: a posting's address
// and documents in, one application of the ledger out. Owns their table and the files taken in for
// them. From there each goes the same way as any other application; no score or saved search is involved.

import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import type { Change } from "../core/change.ts";
import { findInLedger, ledgerJob, type Name } from "../core/ledger.ts";
import { systemOf } from "../core/system.ts";
import { siteOfUrl } from "../boards/sites.ts";
import { folderName } from "../jobs/folder-name.ts";
import type { Posting, PostingSource } from "../jobs/posting.ts";
import { ROLE_TYPE_OF, type LANGUAGES, type RoleType } from "../jobs/terms.ts";

/** The states in which nothing more is done for an application; one that needs the user is still under way. */
const OVER = ["applied", "unconfirmed", "closed", "skipped"];

export const askedShape = z.strictObject({
  id: z.string(),
  company: z.string(),
  title: z.string(),
  url: z.string(),
  state: z.string(),
  /** Why it stopped, or what it waits for. */
  why: z.string().nullable(),
  /** What the user's saved searches would have left the job out for; it is applied to all the same. */
  warnings: z.array(z.string()),
  asked_at: z.string(),
});

/** A posting to apply to, as the user gave it or the job list has it. */
export interface AskedPosting {
  url: string;
  company: string;
  title: string;
  place?: string | undefined;
  text?: string | undefined;
  /** Where it was found, when that is known; otherwise its address says. */
  source?: PostingSource | undefined;
  kind: RoleType;
  /** The language the posting is written in; null when it cannot be told. */
  language: (typeof LANGUAGES)[number] | null;
  warnings: string[];
}

export interface AskedDocuments {
  cv: Buffer;
  letter: Buffer | null;
  /** The letter as a page, where there is one: its text goes into a portal's text field. */
  letterHtml: Buffer | null;
}

/** Puts a role into the ledger and the pipeline as selected, and returns its job; refused when the ledger has the role. */
export type Enter = (change: Change, role: Name) => string;

const BUNDESAGENTUR = /(^|\.)arbeitsagentur\.de$/i;

/** Where an address belongs: a job board, whose page has to be followed to the form, or the system or host it is on. */
function sourceOf(runbooksDir: string, url: string, origins: Partial<Record<string, string>>): PostingSource {
  if (BUNDESAGENTUR.test(new URL(url).hostname)) return "bundesagentur";
  // An unknown company site is named by its host, which every reader of a source treats as unknown.
  return siteOfUrl(url, origins) ?? (systemOf(runbooksDir, "", url) as PostingSource);
}

function postingOf(asked: AskedPosting, source: PostingSource, at: string): Posting {
  return {
    id: `asked-${createHash("sha256").update(asked.url).digest("hex").slice(0, 16)}`,
    source,
    sourceId: asked.url,
    board: "",
    company: asked.company,
    title: asked.title,
    location: asked.place ?? "",
    description: asked.text ?? "",
    postedAt: null,
    applyUrl: asked.url,
    contentHash: "",
    firstSeen: at,
    lastSeen: at,
    mergeKey: "",
    canonicalId: null,
    removedAt: null,
  };
}

const stateOf = (db: DatabaseSync, id: string): string | undefined =>
  (db.prepare("SELECT j.state FROM core_jobs j JOIN asked_applications a ON a.job = j.number WHERE j.number = ?").get(Number(id.slice(4))) as { state: string } | undefined)?.state;

/**
 * Takes an application in and returns its job. Asking for one that is still under way gives that
 * one back; a role the ledger has otherwise is refused. Call it inside a transaction: the ledger
 * is asked and written under one lock, so Autopilot finding the same role cannot add it as well.
 */
export function askForApplication(c: Change, places: { dataDir: string; runbooksDir: string; origins: Partial<Record<string, string>> }, asked: AskedPosting, documents: AskedDocuments, enter: Enter): { id: string; already: boolean } {
  const role: Name = { company: asked.company, role: asked.title, url: asked.url };
  const known = findInLedger(c.db, role);
  const state = known && stateOf(c.db, known.id);
  if (known && state !== undefined && !OVER.includes(state)) return { id: known.id, already: true };

  const id = enter(c, role);
  const job = Number(id.slice(4));
  const posting = postingOf(asked, asked.source ?? sourceOf(places.runbooksDir, asked.url, places.origins), c.at);
  c.db.prepare("INSERT INTO asked_applications (job, posting, warnings, asked_at) VALUES (?, ?, ?, ?)").run(job, JSON.stringify(posting), JSON.stringify(asked.warnings), c.at);
  const applications = join(places.dataDir, "applications");
  const taken = new Set((c.db.prepare("SELECT folder FROM core_applications").all() as { folder: string }[]).map((r) => r.folder));
  const folder = folderName(asked.company, asked.title, applications, taken);
  const about = {
    cv_lang: asked.language ?? "en",
    role_type: ROLE_TYPE_OF[asked.kind],
    cover_letter: documents.letter !== null,
    ...(asked.language && { posting_language: asked.language }),
  };
  c.db.prepare("INSERT INTO core_applications (run, job, folder, front_matter) VALUES (NULL, ?, ?, ?)").run(job, folder, JSON.stringify(about));
  // Last, so that nothing refuses the application once its files are there.
  const dir = join(applications, folder);
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(join(dir, "cv.pdf"), documents.cv);
    if (documents.letter) writeFileSync(join(dir, "cover-letter.pdf"), documents.letter);
    if (documents.letter && documents.letterHtml) writeFileSync(join(dir, "cover-letter.html"), documents.letterHtml);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return { id, already: false };
}

type Row = { job: number; posting: string; warnings: string; asked_at: string; state: string; why: string | null };

/** Every application asked for by hand, in the order asked; `waiting` says which wait for a job board, and why. */
export function listAsked(db: DatabaseSync, waiting: { jobId: string; why: string }[]): z.infer<typeof askedShape>[] {
  const rows = db.prepare("SELECT a.job, a.posting, a.warnings, a.asked_at, j.state, j.why FROM asked_applications a JOIN core_jobs j ON j.number = a.job ORDER BY a.number").all() as Row[];
  return rows.map((r) => {
    const id = `job-${r.job}`;
    const { company, title } = JSON.parse(r.posting) as Posting;
    const why = r.why ?? waiting.find((w) => w.jobId === id)?.why ?? null;
    return { id, company, title, url: ledgerJob(db, id).url, state: r.state, why, warnings: JSON.parse(r.warnings) as string[], asked_at: r.asked_at };
  });
}

/** Whether a job was asked for by hand. */
export const isAsked = (db: DatabaseSync, id: string): boolean => stateOf(db, id) !== undefined;

/** The applications asked for by hand that go on without the user: neither over nor waiting for them. */
export function askedUnderWay(db: DatabaseSync): string[] {
  const rows = db.prepare("SELECT a.job FROM asked_applications a JOIN core_jobs j ON j.number = a.job WHERE j.state NOT IN (SELECT value FROM json_each(?)) ORDER BY a.number").all(JSON.stringify([...OVER, "needs_you"])) as { job: number }[];
  return rows.map((r) => `job-${r.job}`);
}
