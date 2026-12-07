// The user's documents in the core: the PDFs they upload, kept as versions, and the settings of
// each: what the employer sees it as, who gets it and the order of the merged PDF. Changed only by
// the user. Owns their tables and the copy of the newest versions that staging reads; no file in
// the user data directory is read or written except by an explicit import or export.

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { type DocumentsConfig } from "../documents/config.ts";
import { DocumentsError } from "../documents/config.ts";
import { readablePdf } from "../documents/stage-files.ts";
import { errorMessage } from "../util/error.ts";
import { completeOrder, defaultSettings, fileSettingShape, parseSettings, ROLE_TYPES, toRules, type DocumentSettings } from "./document-settings.ts";
import { appendEvent } from "./events.ts";
import { Refusal } from "./refusal.ts";
import type { Change } from "./runs.ts";

/** An uploaded document may be this large; portals refuse far smaller ones. */
const MOST_MB = 10;
const MOST_BYTES = MOST_MB * 1024 * 1024;
/** Where the newest versions are laid out for what reads files; inside the user data directory. */
const VIEW = ".approved-documents";
/** What an export writes beside the PDFs, and an import reads. */
const SIDECAR = "documents.json";

export const perLanguageShape = z.union([z.string(), z.strictObject({ en: z.string().optional(), de: z.string().optional() })]);

const versionShape = z.strictObject({ version: z.number().int(), at: z.string(), who: z.string(), bytes: z.number().int(), pages: z.number().int() });

export const documentListShape = z.strictObject({
  /** The CV and the cover letter built for each job, and the merged PDF, by the name the employer sees. */
  cv: z.strictObject({ name: perLanguageShape }),
  letter: z.strictObject({ name: perLanguageShape }),
  merged: z.strictObject({ name: perLanguageShape }),
  /** The user's own PDFs, in the order the merged PDF holds them (the built ones sit among them in `order`). */
  files: z.array(fileSettingShape.extend({ ...versionShape.shape, versions: z.array(versionShape) })),
  /** "cv", "letter" and the file names, in the order the merged PDF holds them. */
  order: z.array(z.string()),
});

type FileRow = { file: string; version: number; sha: string; bytes: number; pages: number; who: string; at: string };

const shaOf = (content: Uint8Array): string => createHash("sha256").update(content).digest("hex");

/** The newest settings the user kept; null while they changed none. */
function keptSettings(db: DatabaseSync): DocumentSettings | null {
  const row = db.prepare("SELECT settings FROM core_document_settings ORDER BY version DESC LIMIT 1").get() as { settings: string } | undefined;
  return row ? (JSON.parse(row.settings) as DocumentSettings) : null;
}

/** The settings as they stand: the newest kept, else the plain defaults. */
export const settingsOf = (db: DatabaseSync): DocumentSettings => keptSettings(db) ?? defaultSettings();

/** The rules staging reads, derived from the settings. */
export const rulesOf = (db: DatabaseSync): DocumentsConfig => toRules(settingsOf(db));

function keepSettings(c: Change, settings: DocumentSettings, what: string): void {
  let valid: DocumentSettings;
  try {
    valid = parseSettings(settings);
  } catch (error) {
    throw new Refusal(`The settings would not be valid: ${errorMessage(error)}`);
  }
  const version = Number((c.db.prepare("SELECT COALESCE(MAX(version), 0) AS n FROM core_document_settings").get() as { n: number }).n) + 1;
  c.db.prepare("INSERT INTO core_document_settings (version, settings, who, note, at) VALUES (?, ?, ?, ?, ?)").run(version, JSON.stringify(valid), c.who, what, c.at);
  appendEvent(c.db, { subject: { kind: "document", id: "settings" }, kind: "document_settings_changed", who: c.who, reason: c.reason, change: { from: version === 1 ? null : `version ${version - 1}`, to: what }, at: c.at });
}

/** Every version of every uploaded document, without its bytes, the newest of each name first. */
const fileRows = (db: DatabaseSync): FileRow[] =>
  (db.prepare("SELECT file, version, sha, bytes, pages, who, at FROM core_documents ORDER BY file, version DESC").all() as FileRow[]).map((r) => ({ ...r }));

const newest = (db: DatabaseSync): FileRow[] => fileRows(db).filter((r, i, all) => all[i - 1]?.file !== r.file);

const contentOf = (db: DatabaseSync, file: string, version: number): Buffer =>
  Buffer.from((db.prepare("SELECT content FROM core_documents WHERE file = ? AND version = ?").get(file, version) as { content: Uint8Array }).content);

/** The files the user has, which are those the settings list. */
const listed = (db: DatabaseSync): FileRow[] => {
  const names = new Set(settingsOf(db).files.map((f) => f.file));
  return newest(db).filter((r) => names.has(r.file));
};

function checkName(file: string): void {
  const parts = file.split("/");
  if (!/\.pdf$/i.test(file) || file.includes("\\") || parts.some((p) => p === "" || p.startsWith("."))) throw new Refusal(`Give the document a plain file name ending in .pdf, not ${file}.`);
}

/** An uploaded document's name and bytes, refused when either cannot be taken; reading the PDF itself is left to `pagesOf`. */
export function incoming(input: { file?: string | undefined; content?: string | undefined; path?: string | undefined }): { file: string; content: Buffer } {
  if ((input.content === undefined) === (input.path === undefined)) throw new Refusal("Give either the content of a document or the path of a file on this computer.");
  let content: Buffer;
  if (input.path === undefined) content = Buffer.from(input.content as string, "base64");
  else {
    if (!isAbsolute(input.path)) throw new Refusal(`Give the path as an absolute path, not ${input.path}.`);
    const there = statSync(input.path, { throwIfNoEntry: false });
    if (!there?.isFile()) throw new Refusal(`There is no file at ${input.path}.`);
    if (there.size > MOST_BYTES) throw new Refusal(`${input.path} is larger than ${MOST_MB} MB.`);
    content = readFileSync(input.path);
  }
  const file = input.file ?? (input.path === undefined ? undefined : basename(input.path));
  if (file === undefined) throw new Refusal("Give the document a file name.");
  checkName(file);
  if (content.length > MOST_BYTES) throw new Refusal(`${file} is larger than ${MOST_MB} MB.`);
  if (content.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Refusal(`${file} is not a PDF.`);
  return { file, content };
}

/** How many pages a document has; refused when staging could not merge it. */
export async function pagesOf(file: string, content: Buffer): Promise<number> {
  try {
    return (await readablePdf(file, file, content)).getPageCount();
  } catch (error) {
    if (!(error instanceof DocumentsError)) throw error;
    throw new Refusal(`${file} cannot be used: ${error.message}`);
  }
}

/** Keeps a document as its next version, and lists it in the settings when it is not there yet; refused when the newest version holds the same bytes. */
export function addDocument(c: Change, file: string, content: Buffer, pages: number, note: string): { file: string; version: number; pages: number; bytes: number } {
  const now = newest(c.db).find((r) => r.file === file);
  const sha = shaOf(content);
  const settings = settingsOf(c.db);
  const known = settings.files.some((f) => f.file === file);
  if (now?.sha === sha && known) throw new Refusal(`${file} already holds exactly this.`);
  let version = now?.version ?? 0;
  if (now?.sha !== sha) {
    version += 1;
    c.db.prepare("INSERT INTO core_documents (file, version, sha, bytes, pages, content, who, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(file, version, sha, content.length, pages, content, c.who, c.at);
    appendEvent(c.db, { subject: { kind: "document", id: file }, kind: "document_kept", who: c.who, reason: note || c.reason, change: { from: now ? `version ${now.version}` : null, to: `version ${version}` }, at: c.at });
  }
  if (!known) keepSettings(c, { ...settings, files: [...settings.files, { file, name: file, language: null, roleTypes: null }], order: [...settings.order, file] }, `listed ${file}`);
  return { file, version, pages: now?.sha === sha ? now.pages : pages, bytes: content.length };
}

/** What the user's documents are: the settings, and each file with every version. */
export function listDocuments(db: DatabaseSync): z.infer<typeof documentListShape> {
  const settings = settingsOf(db);
  const rows = fileRows(db);
  const kept = new Map(newest(db).map((r) => [r.file, r]));
  const order = completeOrder(settings);
  const files = settings.files
    .filter((f) => kept.has(f.file))
    .sort((a, b) => order.indexOf(a.file) - order.indexOf(b.file))
    .map((f) => {
      const { sha: _sha, file: _file, ...now } = kept.get(f.file) as FileRow;
      return { ...f, ...now, versions: rows.filter((v) => v.file === f.file).map(({ version, at, who, bytes, pages }) => ({ version, at, who, bytes, pages })) };
    });
  return { cv: settings.cv, letter: settings.letter, merged: settings.merged, files, order };
}

const own = (settings: DocumentSettings, file: string) => {
  const found = settings.files.find((f) => f.file === file);
  if (!found) throw new Refusal(`No document of yours is called ${file}.`);
  return found;
};

export type SetDocument = { file: string; name?: string | undefined; language?: "en" | "de" | "any" | undefined; role_types?: string[] | undefined };

/** Changes what the employer sees a file as, the language and the role types that get it; only what is given changes. */
export function setDocument(c: Change, input: SetDocument): void {
  const settings = settingsOf(c.db);
  const was = own(settings, input.file);
  if (input.role_types) for (const type of input.role_types) if (!ROLE_TYPES.includes(type)) throw new Refusal(`${type} is not a role type: ${ROLE_TYPES.join(", ")}.`);
  const next = {
    ...was,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.language !== undefined ? { language: input.language === "any" ? null : input.language } : {}),
    ...(input.role_types !== undefined ? { roleTypes: input.role_types.length === 0 || ROLE_TYPES.every((r) => input.role_types?.includes(r)) ? null : input.role_types } : {}),
  } as typeof was;
  keepSettings(c, { ...settings, files: settings.files.map((f) => (f.file === input.file ? next : f)) }, `changed ${input.file}`);
}

export type SetBuilt = { cv?: z.infer<typeof perLanguageShape> | undefined; letter?: z.infer<typeof perLanguageShape> | undefined; merged?: z.infer<typeof perLanguageShape> | undefined };

/** Changes the names the employer sees the built CV, the built cover letter and the merged PDF as. */
export function setBuilt(c: Change, input: SetBuilt): void {
  const settings = settingsOf(c.db);
  keepSettings(
    c,
    {
      ...settings,
      ...(input.cv !== undefined ? { cv: { name: input.cv } } : {}),
      ...(input.letter !== undefined ? { letter: { name: input.letter } } : {}),
      ...(input.merged !== undefined ? { merged: { name: input.merged } } : {}),
    } as DocumentSettings,
    "changed the names of the CV, the letter and the merged PDF",
  );
}

/** Sets the order the merged PDF holds the documents in; every document must be named once. */
export function setOrder(c: Change, order: string[]): void {
  const settings = settingsOf(c.db);
  const all = completeOrder({ files: settings.files, order: [] });
  const unknown = order.filter((o) => !all.includes(o));
  if (unknown.length > 0) throw new Refusal(`The order names ${unknown.join(", ")}, which are not documents. They are: ${all.join(", ")}.`);
  const missing = all.filter((o) => !order.includes(o));
  if (missing.length > 0 || new Set(order).size !== order.length) throw new Refusal(`Name every document once. They are: ${all.join(", ")}.`);
  keepSettings(c, { ...settings, order }, "changed the order of the merged PDF");
}

/** Stops sending a file: it leaves the list and every application; its versions stay in the history. */
export function removeDocument(c: Change, file: string): void {
  const settings = settingsOf(c.db);
  own(settings, file);
  keepSettings(c, { ...settings, files: settings.files.filter((f) => f.file !== file), order: settings.order.filter((o) => o !== file) }, `removed ${file}`);
}

/** One version of a document, by default the newest; refused when there is none. */
export function documentOf(db: DatabaseSync, file: string, version?: number): { file: string; version: number; content: string } {
  const versions = fileRows(db).filter((r) => r.file === file);
  const row = version === undefined ? versions[0] : versions.find((v) => v.version === version);
  if (!row) throw new Refusal(versions.length === 0 ? `No document is kept as ${file}.` : `${file} has no version ${version}.`);
  return { file, version: row.version, content: contentOf(db, file, row.version).toString("base64") };
}

/** Takes an earlier version of a document into use again, as a new version. */
export function restoreDocument(c: Change, file: string, version: number): { file: string; version: number; pages: number; bytes: number } {
  const versions = fileRows(c.db).filter((r) => r.file === file);
  const old = versions.find((v) => v.version === version);
  if (!old) throw new Refusal(versions.length === 0 ? `No document is kept as ${file}.` : `${file} has no version ${version}.`);
  if (versions[0] === old) throw new Refusal(`${file} is at version ${version} already.`);
  return addDocument(c, file, contentOf(c.db, file, version), old.pages, `restored version ${version}`);
}


/** Whether anything of the user's documents is kept: a file or a change of the settings. */
export function hasDocuments(db: DatabaseSync): boolean {
  return keptSettings(db) !== null || newest(db).length > 0;
}

export type Seed = { settings: DocumentSettings | null; found: { file: string; content: Buffer; pages: number }[]; skipped: { file: string; why: string }[] };

/** Reads a folder of PDFs, and the settings an export wrote beside them, without keeping anything. */
export async function readForSeed(folder: string): Promise<Seed> {
  if (!isAbsolute(folder)) throw new Refusal(`Give the folder as an absolute path, not ${folder}.`);
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Refusal(`There is no folder at ${folder}.`);
  let settings: DocumentSettings | null = null;
  const sidecar = join(folder, SIDECAR);
  if (existsSync(sidecar)) {
    try {
      settings = parseSettings(JSON.parse(readFileSync(sidecar, "utf8")));
    } catch (error) {
      throw new Refusal(`${sidecar} cannot be used: ${errorMessage(error)}`);
    }
  }
  const found: Seed["found"] = [];
  const skipped: Seed["skipped"] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.pdf$/i.test(entry.name) || entry.name.startsWith(".")) continue;
    try {
      const { content } = incoming({ file: entry.name, path: resolve(join(folder, entry.name)) });
      found.push({ file: entry.name, content, pages: await pagesOf(entry.name, content) });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      skipped.push({ file: entry.name, why: error.message });
    }
  }
  return { settings, found, skipped };
}

/** Keeps what `readForSeed` found; refused when the database holds documents already, since a seed fills an empty one. */
export function seedDocuments(c: Change, read: Seed): { added: string[]; skipped: Seed["skipped"] } {
  if (hasDocuments(c.db)) throw new Refusal("Documents are kept already. An import fills an empty database; change them on the Documents page.");
  const added: string[] = [];
  for (const { file, content, pages } of read.found) {
    addDocument(c, file, content, pages, "imported from a folder");
    added.push(file);
  }
  if (read.settings) {
    const have = new Set(added);
    const settings = { ...read.settings, files: read.settings.files.filter((f) => have.has(f.file)) };
    keepSettings(c, { ...settings, order: read.settings.order.filter((o) => ["cv", "letter", ...have].includes(o)) }, "imported from a folder");
  }
  return { added, skipped: read.skipped };
}

/** Writes the PDFs and their settings into a folder; a file it replaces is kept beside it. */
export function exportDocuments(c: Change, dataDir: string, folder: string | undefined): { folder: string; written: string[]; backups: string[] } {
  if (folder !== undefined && !isAbsolute(folder)) throw new Refusal(`Give the folder as an absolute path, not ${folder}.`);
  const into = folder ?? join(dataDir, "backup", "documents");
  const wanted: { label: string; target: string; content: Buffer }[] = [
    { label: SIDECAR, target: join(into, SIDECAR), content: Buffer.from(`${JSON.stringify(settingsOf(c.db), null, 2)}\n`) },
    ...listed(c.db).map((r) => ({ label: r.file, target: join(into, r.file), content: contentOf(c.db, r.file, r.version) })),
  ];
  const written: string[] = [];
  const backups: string[] = [];
  for (const { label, target, content } of wanted) {
    const there = existsSync(target) ? readFileSync(target) : null;
    if (there?.equals(content)) continue;
    mkdirSync(dirname(target), { recursive: true });
    if (there) {
      const backup = `${target}.before-export-${c.at.replaceAll(":", "-")}`;
      copyFileSync(target, backup);
      backups.push(backup);
    }
    writeFileSync(target, content);
    written.push(label);
  }
  appendEvent(c.db, { subject: { kind: "document", id: "export" }, kind: "documents_exported", who: c.who, reason: c.reason, change: { from: null, to: `${written.length} files into ${into}` }, at: c.at });
  return { folder: into, written, backups };
}

/** Writes a file only when it differs, renamed into place so that a reader never sees half of it. */
function put(path: string, content: Buffer): void {
  if (existsSync(path) && readFileSync(path).equals(content)) return;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const next = `${path}.${process.pid}.next`;
  writeFileSync(next, content, { mode: 0o600 });
  renameSync(next, path);
}

/**
 * What staging reads: the rules the settings make and a copy of the newest documents on disk.
 * Read on its own connection, which may be asked inside a transaction. Null before a database exists.
 */
export function keptDocuments(dataDir: string): { documentsDir: string; rules: DocumentsConfig } | null {
  const database = join(dataDir, "otium.db");
  if (!existsSync(database)) return null;
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 10000;");
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'core_document_settings'").get()) return null;
    const documentsDir = join(dataDir, VIEW, "documents");
    mkdirSync(documentsDir, { recursive: true, mode: 0o700 });
    const rows = listed(db);
    for (const r of rows) put(join(documentsDir, r.file), contentOf(db, r.file, r.version));
    const wanted = new Set(rows.map((r) => r.file));
    for (const entry of readdirSync(documentsDir, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && !wanted.has(relative(documentsDir, join(entry.parentPath, entry.name)))) rmSync(join(entry.parentPath, entry.name), { force: true });
    }
    return { documentsDir, rules: rulesOf(db) };
  } finally {
    db.close();
  }
}
