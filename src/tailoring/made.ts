// The CVs and letters made on request, for a posting the user gave or a job of the job list: asking
// for them, writing them one after the other in the background, making them again and removing them.
// Owns their table and their folders under tailored/ in the user data directory. Nothing here
// applies to a job, and Autopilot knows nothing of them.

import { folderName } from "../jobs/folder-name.ts";
import { mkdirSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import type { Change } from "../core/change.ts";
import { transaction } from "../core/db.ts";
import { appendEvent } from "../core/events.ts";
import { Refusal } from "../core/refusal.ts";
import { LANGUAGES, WORK_MODES } from "../jobs/terms.ts";
import { answeredLogisticsOf } from "../profile/facts.ts";
import { JOB_TYPES } from "../profile/profile.ts";
import { environmentOf } from "../settings/environment.ts";
import { partOff } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";
import { errorMessage } from "../util/error.ts";
import { frontMatterFor, writeJobPosting } from "./application.ts";
import { runCv } from "./cv.ts";
import { intakeFor } from "./intake.ts";
import { filesOf, fileShape, pdfsIn } from "./pdfs.ts";
import { readingOf, readPosting, type GivenPosting } from "./read-posting.ts";
import { evidenceOf, missingToWrite, modelsOf, NO_BASE, runnerOf, writeDocuments, type WriterPlaces } from "./write.ts";

/** The folder of the user data directory they are kept in, apart from the applications. */
const FOLDER = "tailored";
const STATES = ["waiting", "writing", "ready", "failed"] as const;

export const madeShape = z.strictObject({
  id: z.string(),
  /** The job of the job list they were made for; null for a posting the user gave. */
  job: z.string().nullable(),
  company: z.string(),
  title: z.string(),
  url: z.string(),
  letter: z.boolean(),
  /** ready also while an earlier version is kept after a failure, which `failure` then says. */
  state: z.enum(STATES),
  failure: z.string().nullable(),
  asked_at: z.string(),
  made_at: z.string().nullable(),
  folder: z.string().nullable(),
  files: z.array(fileShape),
  base: z.strictObject({ id: z.string(), version: z.number().int() }).nullable(),
  keywords: z.strictObject({ asked: z.array(z.string()), found: z.array(z.string()) }).nullable(),
  /** What the checks and the judge found; the user reads these before using the documents. */
  problems: z.array(z.string()),
  /** What code read of the posting, null for what it does not state. */
  read: z.strictObject({ place: z.string().nullable(), work_mode: z.enum(WORK_MODES).nullable(), kind: z.enum(JOB_TYPES), language: z.enum(LANGUAGES).nullable(), hours_per_week: z.number().nullable(), must_haves: z.number().int() }),
});
export type Made = z.infer<typeof madeShape>;

type Result = Pick<Made, "keywords" | "problems"> & { base: NonNullable<Made["base"]> };
interface Row {
  number: number;
  job: string | null;
  posting: string;
  letter: number;
  state: Made["state"];
  failure: string | null;
  folder: string | null;
  writing: string | null;
  result: string | null;
  asked_at: string;
  made_at: string | null;
}

const idOf = (number: number): string => `made-${number}`;
const NOT_NOW = "They are waiting or being written.";

function rowOf(db: DatabaseSync, id: string): Row {
  const number = /^made-(\d+)$/.exec(id)?.[1];
  const row = number && (db.prepare("SELECT * FROM made_documents WHERE number = ?").get(Number(number)) as Row | undefined);
  if (!row) throw new Refusal(`There are no documents ${id}.`);
  return row;
}

const pdfsOfRow = (dataDir: string, row: Row): Map<string, string> => (row.folder ? pdfsIn(join(dataDir, FOLDER), basename(row.folder)) : new Map());

function madeOf(dataDir: string, row: Row): Made {
  const posting = JSON.parse(row.posting) as GivenPosting;
  const result = row.result === null ? null : (JSON.parse(row.result) as Result);
  return {
    id: idOf(row.number),
    job: row.job,
    company: posting.company,
    title: posting.title,
    url: posting.url ?? "",
    letter: row.letter === 1,
    state: row.state,
    failure: row.failure,
    asked_at: row.asked_at,
    made_at: row.made_at,
    folder: row.folder,
    files: filesOf(pdfsOfRow(dataDir, row)),
    base: result?.base ?? null,
    keywords: result?.keywords ?? null,
    problems: result?.problems ?? [],
    read: readingOf(posting),
  };
}

/** One set of documents; refused when there is none by that id. */
export const madeDocuments = (db: DatabaseSync, dataDir: string, id: string): Made => madeOf(dataDir, rowOf(db, id));

/** Every set of documents, newest first, or those of one job of the job list. */
export function listMade(db: DatabaseSync, dataDir: string, job?: string): Made[] {
  const rows = db.prepare("SELECT * FROM made_documents WHERE ? IS NULL OR job = ? ORDER BY number DESC").all(job ?? null, job ?? null) as unknown as Row[];
  return rows.map((r) => madeOf(dataDir, r));
}

/** Whether documents are being written, or are waiting to be while writing is switched on. */
export const makingDocuments = (db: DatabaseSync, dataDir: string): boolean =>
  db.prepare("SELECT 1 FROM made_documents WHERE state = 'writing' LIMIT 1").get() !== undefined || (db.prepare("SELECT 1 FROM made_documents WHERE state = 'waiting' LIMIT 1").get() !== undefined && !writingOff(dataDir));

function writingOff(dataDir: string): boolean {
  const settings = Settings.open(dataDir);
  try {
    return partOff(settings, "tailor") !== null;
  } finally {
    settings.close();
  }
}

/** The path of one of their PDFs; refused when they have no such file. */
export function madeFile(db: DatabaseSync, dataDir: string, id: string, file: string): string {
  const path = pdfsOfRow(dataDir, rowOf(db, id)).get(file);
  if (!path) throw new Refusal(`${id} has no document ${file}.`);
  return path;
}

const event = (c: Change, id: string, kind: string, from: string | null, to: string): void =>
  appendEvent(c.db, { subject: { kind: "made_documents", id }, kind, who: c.who, reason: c.reason, change: { from, to }, at: c.at });

function refuseWhenMissing(db: DatabaseSync, places: WriterPlaces): void {
  const missing = missingToWrite(db, places);
  if (missing.length > 0) throw new Refusal(missing.join(" "));
}

/** Asks for a CV, and a letter unless told not to, for a posting; refused without what writing needs, or when the job has them already. */
export function askForDocuments(c: Change, places: WriterPlaces, posting: GivenPosting, letter: boolean, job: string | null): string {
  refuseWhenMissing(c.db, places);
  const held = job && (c.db.prepare("SELECT number FROM made_documents WHERE job = ?").get(job) as { number: number } | undefined);
  if (held) throw new Refusal(`The documents of ${job} are ${idOf(held.number)}. To write them anew, use make_documents_again.`);
  const { lastInsertRowid } = c.db.prepare("INSERT INTO made_documents (job, posting, letter, state, asked_at) VALUES (?, ?, ?, 'waiting', ?)").run(job, JSON.stringify(posting), letter ? 1 : 0, c.at);
  const id = idOf(Number(lastInsertRowid));
  event(c, id, "documents_asked", null, "waiting");
  return id;
}

/** Asks for them to be written anew; the earlier ones stay until the new ones are there. */
export function askAgain(c: Change, places: WriterPlaces, id: string): void {
  const row = rowOf(c.db, id);
  if (row.state === "waiting" || row.state === "writing") throw new Refusal(`${id} is already asked for. ${NOT_NOW}`);
  refuseWhenMissing(c.db, places);
  c.db.prepare("UPDATE made_documents SET state = 'waiting', failure = NULL, asked_at = ? WHERE number = ?").run(c.at, row.number);
  event(c, id, "documents_asked", row.state, "waiting");
}

/** Deletes them and their files, also before they are first written; refused while they are written anew, since the earlier ones are in use. */
export function removeMade(c: Change, dataDir: string, id: string): void {
  const row = rowOf(c.db, id);
  if (row.folder && (row.state === "waiting" || row.state === "writing")) throw new Refusal(`${id} cannot be removed now. ${NOT_NOW}`);
  c.db.prepare("DELETE FROM made_documents WHERE number = ?").run(row.number);
  event(c, id, "documents_removed", row.state, "removed");
  clear(dataDir, row.folder);
  clear(dataDir, row.writing);
}

function clear(dataDir: string, folder: string | null): void {
  if (folder) rmSync(join(dataDir, FOLDER, basename(folder)), { recursive: true, force: true });
}

/** Writes the documents of a posting into `folder`; throws with the reason when there is no CV to show for it. */
async function write(db: DatabaseSync, places: WriterPlaces, folder: string, posting: GivenPosting, letter: boolean, at: string): Promise<Result> {
  const { dataDir } = places;
  const evidence = evidenceOf(db);
  if (evidence.bases.length === 0) throw new Error(NO_BASE);
  const read = readPosting(posting);
  const intake = intakeFor({ at, logistics: answeredLogisticsOf(evidence.own), postingLanguage: read.posting_language, coverLetter: letter, contact: null });
  const frontMatter = frontMatterFor({ company: posting.company, title: posting.title, applyUrl: posting.url ?? "" }, read, intake);
  writeJobPosting(join(dataDir, folder), frontMatter, { description: posting.text });

  const settings = Settings.open(dataDir);
  let models;
  let runner;
  try {
    models = modelsOf(places, settings);
    runner = runnerOf(dataDir, environmentOf(places, settings));
  } finally {
    settings.close();
  }
  const { result, written } = await writeDocuments(dataDir, folder, { frontMatter, brief: [] }, evidence, models);
  if (!written) throw new Error(result.stderr.replace(/^✗ /, ""));
  const problems = written.checks.flatMap((c) => c.failures);
  if (!written.base?.id) throw new Error(`The writer's answer could not be used: ${problems.join("; ")}`);
  const build = await runCv(runner, "build", folder);
  if (!build.ok) throw new Error(`The PDFs could not be built: ${`${build.stdout}\n${build.stderr}`.trim()}`);
  const check = await runCv(runner, "ats-check", folder);
  if (!check.ok) problems.push(`The check of the PDFs failed: ${`${check.stdout}\n${check.stderr}`.trim()}`);
  return { base: written.base, keywords: written.keywords ?? null, problems };
}

/** Resolves when the signal aborts. */
function aborted(signal: AbortSignal): { done: Promise<"aborted">; forget(): void } {
  let stop = (): void => undefined;
  const done = new Promise<"aborted">((resolve) => {
    stop = () => resolve("aborted");
    signal.addEventListener("abort", stop, { once: true });
  });
  return { done, forget: () => signal.removeEventListener("abort", stop) };
}

/**
 * The background work: each call writes the documents asked for longest ago, or does nothing. The
 * first call ends what an earlier process left half written, which is not written again by itself,
 * since each write costs model calls. Run it in one process only.
 */
export function documentsWriter(db: DatabaseSync, places: WriterPlaces, now: () => Date, signal: AbortSignal): () => Promise<void> {
  const change = (reason: string): Change => ({ db, who: "pipeline", reason, at: now().toISOString() });
  /** Ends a write that gave nothing new: the earlier documents stay in use, where there are any. */
  const fail = (row: Row, failure: string): void => {
    transaction(db, () => {
      const state = row.folder ? "ready" : "failed";
      const { changes } = db.prepare("UPDATE made_documents SET state = ?, failure = ?, writing = NULL WHERE number = ? AND writing IS ?").run(state, failure, row.number, row.writing);
      if (changes === 0) return;
      event(change(failure), idOf(row.number), "documents_failed", "writing", state);
    });
    clear(places.dataDir, row.writing);
  };
  let cleared = false;
  return async () => {
    if (!cleared) {
      for (const row of db.prepare("SELECT * FROM made_documents WHERE state = 'writing'").all() as unknown as Row[]) fail(row, "Otium stopped while they were being written.");
      cleared = true;
    }
    if (!makingDocuments(db, places.dataDir)) return;
    const row = transaction(db, (): Row | null => {
      const next = db.prepare("SELECT * FROM made_documents WHERE state = 'waiting' ORDER BY asked_at, number LIMIT 1").get() as Row | undefined;
      if (!next) return null;
      const { company, title } = JSON.parse(next.posting) as GivenPosting;
      const writing = join(FOLDER, folderName(company, title, join(places.dataDir, FOLDER), new Set()));
      mkdirSync(join(places.dataDir, writing), { recursive: true });
      db.prepare("UPDATE made_documents SET state = 'writing', writing = ? WHERE number = ?").run(writing, next.number);
      return { ...next, state: "writing", writing };
    });
    if (!row?.writing) return;
    const stop = aborted(signal);
    try {
      const work = write(db, places, row.writing, JSON.parse(row.posting) as GivenPosting, row.letter === 1, now().toISOString()).catch((error: unknown) => ({ failure: errorMessage(error) }));
      const result = await Promise.race([work, stop.done]);
      // A stopping service does not wait minutes for a model; the next start says what became of it.
      if (result === "aborted") return;
      if ("failure" in result) return fail(row, result.failure);
      // Removed meanwhile, they are nobody's; a set asked for since may have the same number, but not this folder.
      const kept = transaction(db, () => {
        const c = change("written");
        const { changes } = db.prepare("UPDATE made_documents SET state = 'ready', failure = NULL, folder = writing, writing = NULL, result = ?, made_at = ? WHERE number = ? AND writing IS ?").run(JSON.stringify(result), c.at, row.number, row.writing);
        if (changes > 0) event(c, idOf(row.number), "documents_made", "writing", "ready");
        return changes > 0;
      });
      clear(places.dataDir, kept ? row.folder : row.writing);
    } finally {
      stop.forget();
    }
  };
}
