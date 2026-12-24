// The name of an application's folder, made from its company and role. Owns the name only; the
// folder is made by whoever keeps files in it.

import { existsSync } from "node:fs";
import { join } from "node:path";

/** The tailoring skill keeps folder names under 40 characters. */
const MAX_FOLDER = 39;
const MAX_COMPANY = 24;

/** Legal forms and filler that do not belong in a folder name. */
const DROPPED_WORDS = new Set([
  "gmbh", "mbh", "ag", "se", "kg", "kgaa", "ohg", "gbr", "ug", "ev", "co", "inc", "ltd", "llc", "plc", "corp",
  "corporation", "limited", "bv", "nv", "sa", "sas", "sarl", "spa", "ab", "as", "oy", "the", "und", "and",
]);

/** Gender markers in German job titles: (m/w/d), w/m/x, (all genders) and similar. */
const GENDER = /\((?:[mwfdx]\s*\/\s*){1,3}[mwfdx]\)|\b(?:[mwfdx]\s*\/\s*){2,3}[mwfdx]\b|\((?:all genders?|alle geschlechter|gn\*?)\)|\*innen\b|:innen\b/gi;

/**
 * The folder name for a posting: the company without its legal form and the role
 * without gender markers, each in PascalCase, joined by "_" and kept under 40
 * characters. A name already in use (a folder on disk or another draft) gets "_2", "_3".
 */
export function folderName(company: string, role: string, applicationsDir: string, taken: Set<string>): string {
  const c = pascal(company, true).slice(0, MAX_COMPANY) || "Company";
  const roleWords = words(role.replace(GENDER, " "), false);
  let r = "";
  for (const w of roleWords) {
    if (c.length + 1 + r.length + w.length > MAX_FOLDER) break;
    r += w;
  }
  if (r === "") r = (roleWords[0] ?? "Role").slice(0, MAX_FOLDER - c.length - 1);
  const base = `${c}_${r}`;
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : `_${n}`;
    const name = `${base.slice(0, MAX_FOLDER - suffix.length)}${suffix}`;
    if (!taken.has(name) && !existsSync(join(applicationsDir, name))) return name;
  }
}

function pascal(text: string, dropLegal: boolean): string {
  return words(text, dropLegal).join("");
}

function words(text: string, dropLegal: boolean): string[] {
  return transliterate(text)
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w !== "" && !(dropLegal && DROPPED_WORDS.has(w.toLowerCase())))
    .map((w) => w[0]!.toUpperCase() + w.slice(1));
}

function transliterate(text: string): string {
  return text
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "");
}
