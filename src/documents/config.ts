// What staging reads of the user's documents: which go with each application, under which upload
// name, for which language and role types, and the order of the merged Anlagen PDF. The core
// derives it from the document settings it keeps; no file is read here.

import { JD_ENUMS } from "../tailoring/application.ts";

/** The role types a document can be limited to. */
export const ROLE_TYPES: readonly string[] = JD_ENUMS.roleType;
export const ROLE_TYPE_ENUM = JD_ENUMS.roleType;

export const LANGUAGES = ["en", "de"] as const;
export type Language = (typeof LANGUAGES)[number];

export class DocumentsError extends Error {}

/** One value, or one per language. */
export type PerLanguage = string | { en?: string | undefined; de?: string | undefined };

export interface DocumentRule {
  id: string;
  /** documents: a PDF the user uploaded. application: built by the CV tools in the job's folder. */
  from: "documents" | "application";
  file: PerLanguage;
  name: PerLanguage;
  /** Staged only for these role types; every role type when null. */
  roleTypes: string[] | null;
  /** Staged only when the job takes a cover letter. */
  coverLetter: boolean;
  /** Staged only for applications in this language; every language when null. */
  language: Language | null;
}

export interface DocumentsConfig {
  documents: DocumentRule[];
  anlagenName: PerLanguage;
  /** Every document id, in the order they go into the merged PDF. */
  order: string[];
}

/**
 * The value for `language`: the variant in that language, else the first one listed.
 * `language` in the result is null for a single value.
 */
export function pick(value: PerLanguage, language: Language): { value: string; language: Language | null } {
  if (typeof value === "string") return { value, language: null };
  const own = value[language];
  if (own) return { value: own, language };
  for (const l of Object.keys(value) as Language[]) {
    const v = value[l];
    if (v) return { value: v, language: l };
  }
  throw new Error("A per-language value has no variant.");
}
