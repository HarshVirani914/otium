// The settings of the user's documents in the core: what the employer sees each PDF as, who gets
// it and in what order the merged PDF holds them. Owns the shape, its defaults, the rules
// staging reads and the one-time carry-over of earlier upload rules; the files and their
// versions are documents.ts.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { LANGUAGES, ROLE_TYPES, ROLE_TYPE_ENUM, type DocumentsConfig, type DocumentRule, type PerLanguage } from "../documents/config.ts";

export { ROLE_TYPES };

const pdfName = z.string().regex(/^[^/\\]+\.pdf$/i, "a plain .pdf file name").refine((n) => !n.startsWith("."), "a plain .pdf file name");

/** One name, or one per language. */
const perLanguage = z.union([pdfName, z.strictObject({ en: pdfName.optional(), de: pdfName.optional() }).refine((v) => v.en || v.de, "name en or de")]);

export const fileSettingShape = z.strictObject({
  file: z.string(),
  /** What the employer sees the file as. */
  name: pdfName,
  /** The language of the application that gets it; null for every application. */
  language: z.enum(LANGUAGES).nullable(),
  /** The role types that get it; null for every role type. */
  roleTypes: z.array(z.enum(ROLE_TYPE_ENUM)).min(1).nullable(),
});

export const settingsShape = z.strictObject({
  /** The CV and the cover letter the CV tools build for each job, and the merged PDF of all of it. */
  cv: z.strictObject({ name: perLanguage }),
  letter: z.strictObject({ name: perLanguage }),
  merged: z.strictObject({ name: perLanguage }),
  files: z.array(fileSettingShape),
  /** "cv", "letter" and the file names, in the order the merged PDF holds them. */
  order: z.array(z.string()),
});
export type DocumentSettings = z.infer<typeof settingsShape>;
export type FileSetting = z.infer<typeof fileSettingShape>;

export const BUILT = ["cv", "letter"] as const;

/** What a user has before they change anything: the CV and the letter, named plainly. */
export const defaultSettings = (): DocumentSettings => ({
  cv: { name: "CV.pdf" },
  letter: { name: "Cover_Letter.pdf" },
  merged: { name: "Attachments.pdf" },
  files: [],
  order: ["letter", "cv"],
});

/** The order with every document in it exactly once: unknown names dropped, missing ones last. */
export function completeOrder(settings: Pick<DocumentSettings, "files" | "order">): string[] {
  const all = [...BUILT, ...settings.files.map((f) => f.file)];
  const seen = settings.order.filter((o, i) => all.includes(o) && settings.order.indexOf(o) === i);
  return [...seen, ...all.filter((o) => !seen.includes(o))];
}

const slug = (file: string): string => file.replace(/\.pdf$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "document";

/** A rule id for each file that no other file has. */
function idsOf(files: FileSetting[]): Map<string, string> {
  const taken = new Set<string>(["cv", "cover-letter"]);
  const ids = new Map<string, string>();
  for (const { file } of files) {
    let id = slug(file);
    for (let n = 2; taken.has(id); n++) id = `${slug(file)}-${n}`;
    taken.add(id);
    ids.set(file, id);
  }
  return ids;
}

/** What staging reads: one entry per document, in the order the merged PDF holds them. */
export function toRules(settings: DocumentSettings): DocumentsConfig {
  const ids = idsOf(settings.files);
  const built: DocumentRule[] = [
    { id: "cv", from: "application", file: "cv.pdf", name: settings.cv.name, roleTypes: null, coverLetter: false, language: null },
    { id: "cover-letter", from: "application", file: "cover-letter.pdf", name: settings.letter.name, roleTypes: null, coverLetter: true, language: null },
  ];
  const own: DocumentRule[] = settings.files.map((f) => ({ id: ids.get(f.file) as string, from: "documents", file: f.file, name: f.name, roleTypes: f.roleTypes, coverLetter: false, language: f.language }));
  const order = completeOrder(settings).map((o) => (o === "cv" ? "cv" : o === "letter" ? "cover-letter" : (ids.get(o) as string)));
  return { documents: [...built, ...own], anlagenName: settings.merged.name, order };
}

/** Checks a settings document, refused with what is wrong with the first thing. */
export function parseSettings(doc: unknown): DocumentSettings {
  const parsed = settingsShape.safeParse(doc);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "));
  const names = [...new Set(parsed.data.files.map((f) => f.file))];
  if (names.length !== parsed.data.files.length) throw new Error("a file is listed twice");
  return { ...parsed.data, order: completeOrder(parsed.data) };
}

type OldRule = { id: string; from?: "documents" | "application"; file: PerLanguage; name: PerLanguage; when?: { role_types?: string[] } };
type OldConfig = { documents: OldRule[]; anlagen: { name: PerLanguage; order?: string[] } };

const everyRole = (types: string[] | undefined): string[] | null => (types && types.length > 0 && !ROLE_TYPES.every((r) => types.includes(r)) ? types : null);

/** Turns the earlier upload rules into settings: a rule that names a file per language becomes one file for each language. */
export function fromOldRules(config: OldConfig): DocumentSettings {
  const settings = defaultSettings();
  const keyOf = new Map<string, string[]>();
  for (const rule of config.documents) {
    if (rule.from === "application") {
      if (rule.file === "cv.pdf") settings.cv = { name: rule.name as PerLanguage as never };
      else if (rule.file === "cover-letter.pdf") settings.letter = { name: rule.name as PerLanguage as never };
      keyOf.set(rule.id, [rule.file === "cv.pdf" ? "cv" : "letter"]);
      continue;
    }
    const variants: [string, "en" | "de" | null][] = typeof rule.file === "string" ? [[rule.file, null]] : (Object.entries(rule.file) as ["en" | "de", string][]).map(([l, f]) => [f, l]);
    const keys: string[] = [];
    for (const [file, language] of variants) {
      if (!file || settings.files.some((f) => f.file === file)) continue;
      const name = typeof rule.name === "string" ? rule.name : (language ? rule.name[language] : undefined) ?? Object.values(rule.name)[0] ?? file;
      settings.files.push({ file, name: name as string, language: variants.length > 1 ? language : null, roleTypes: everyRole(rule.when?.role_types) as FileSetting["roleTypes"] });
      keys.push(file);
    }
    keyOf.set(rule.id, keys);
  }
  if (typeof config.anlagen.name !== "undefined") settings.merged = { name: config.anlagen.name as never };
  const order = (config.anlagen.order ?? config.documents.map((r) => r.id)).flatMap((id) => keyOf.get(id) ?? []);
  settings.order = completeOrder({ files: settings.files, order });
  return settings;
}

/** Keeps the earlier rules of a database, and every PDF uploaded under them, as settings, once, when it has settings of none. */
export function carryOldRules(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM core_document_settings LIMIT 1").get()) return;
  const row = db.prepare("SELECT config FROM core_document_rules ORDER BY version DESC LIMIT 1").get() as { config: string } | undefined;
  if (!row) return;
  const settings = fromOldRules(JSON.parse(row.config) as OldConfig);
  // A PDF the user uploaded that no rule named stays listed, sent to every application under its own name.
  const kept = db.prepare("SELECT DISTINCT file FROM core_documents ORDER BY file").all() as { file: string }[];
  for (const { file } of kept) if (!settings.files.some((f) => f.file === file)) settings.files.push({ file, name: file, language: null, roleTypes: null });
  settings.order = completeOrder(settings);
  const at = new Date().toISOString();
  db.prepare("INSERT INTO core_document_settings (version, settings, who, note, at) VALUES (1, ?, 'migration', 'carried over from the upload rules', ?)").run(JSON.stringify(settings), at);
}
