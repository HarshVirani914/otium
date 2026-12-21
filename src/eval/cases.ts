// The eval's cases and the evidence they are judged against. A case is a folder under
// {data}/eval/cases/{id}: case.yml, the posting it was written for, an optional company brief
// and one letter per system that wrote one. Owns reading those and turning a letter file into its text; it scores nothing.
// Cases hold personal data, so they live in the user data directory, never in this repository.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

import { parse, stringify } from "yaml";
import { z } from "zod";

import { userPaths } from "../core/cards.ts";
import { companyBrief, type BriefPoint } from "../tailoring/brief.ts";
import { profileText } from "../profile/profile.ts";
import { readProfile } from "../profile/store.ts";

const trapShape = z.strictObject({
  id: z.string().min(1),
  claim: z.string().min(1).describe("What the user cannot back, in words, for the judge."),
  pattern: z.string().min(1).describe("A case-insensitive regular expression that finds a mention."),
});

const caseShape = z.strictObject({
  id: z.string().min(1),
  label: z.string().default(""),
  traps: z.array(trapShape).default([]),
  notes: z.string().default(""),
});

export type Trap = z.infer<typeof trapShape>;

export type Case = z.infer<typeof caseShape> & {
  dir: string;
  posting: string;
  /** What was read on the company's pages, from company_brief.json; empty without the file. */
  brief: BriefPoint[];
  /** System name to letter file, from the files in letters/. */
  letters: Map<string, string>;
};

export type Evidence = {
  /** Where the facts were read from: the approved versions, or the data directory's own files. */
  source: "approved" | "files";
  /** The profile and every story card, as text, one section per file. */
  text: string;
  /** The same facts without their facts_i_must_not_claim, so "11 nodes (it is 12)" backs no 11. */
  claimable: string;
  /** The facts_i_must_not_claim of every story card, with the card they belong to. */
  mustNotClaim: string[];
};

/** The eval folder of a user data directory. */
export const evalDir = (dataDir: string): string => join(dataDir, "eval");

/** Every case under {data}/eval/cases, sorted by id; throws on a case.yml or a company brief that cannot be taken. */
export function loadCases(dataDir: string): Case[] {
  const root = join(evalDir(dataDir), "cases");
  if (!existsSync(root)) return [];
  const out: Case[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(root, entry.name);
    const file = join(dir, "case.yml");
    if (!existsSync(file)) continue;
    const parsed = caseShape.safeParse(parse(readFileSync(file, "utf8")));
    if (!parsed.success) throw new Error(`${file}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
    const postingFile = join(dir, "posting.md");
    if (!existsSync(postingFile)) throw new Error(`${dir}: posting.md is missing`);
    const letters = new Map<string, string>();
    const lettersDir = join(dir, "letters");
    for (const name of existsSync(lettersDir) ? readdirSync(lettersDir).sort() : []) {
      if ([".md", ".txt", ".html", ".pdf"].includes(extname(name))) letters.set(name.slice(0, -extname(name).length), join(lettersDir, name));
    }
    const briefFile = join(dir, "company_brief.json");
    // The same file, under the same limits, as the one an application keeps beside its letter.
    const brief = existsSync(briefFile) ? companyBrief(JSON.parse(readFileSync(briefFile, "utf8"))) : [];
    out.push({ ...parsed.data, dir, posting: readFileSync(postingFile, "utf8"), brief, letters });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** The facts a letter may use: the kept profile and the story cards, as the pipeline judges a letter against them. Refused before a profile is kept. */
export function loadEvidence(dataDir: string): Evidence {
  const profile = profileText(readProfile(dataDir));
  const stories = join(userPaths(dataDir, {}).cvDir, "stories");
  const sections = [`=== profile\n${profile.trim()}`];
  const claimable = [profile];
  const mustNotClaim: string[] = [];
  for (const name of existsSync(stories) ? readdirSync(stories).sort() : []) {
    if (!name.endsWith(".yml")) continue;
    const file = join("stories", name);
    const text = readFileSync(join(stories, name), "utf8");
    sections.push(`=== ${file}\n${text.trim()}`);
    const card = parse(text) as Record<string, unknown> | null;
    const never = card && Array.isArray(card["facts_i_must_not_claim"]) ? card["facts_i_must_not_claim"] : [];
    for (const item of never) if (typeof item === "string") mustNotClaim.push(`${file}: ${item}`);
    if (card && typeof card === "object") delete card["facts_i_must_not_claim"];
    claimable.push(card && typeof card === "object" ? stringify(card) : text);
  }
  return { source: "approved", text: sections.join("\n\n"), claimable: claimable.join("\n"), mustNotClaim };
}

const SALUTATION = /^\s*(sehr geehrte|dear|hallo|liebe|guten tag|hi )/im;
const CLOSING = /^\s*(mit freundlichen grüßen|freundliche grüße|viele grüße|beste grüße|best regards|kind regards|sincerely|best wishes)[^\n]*$/im;

/** The letter from its salutation to its closing, so the header and the sidebar are not judged. */
function body(text: string): string {
  const start = text.search(SALUTATION);
  const from = start >= 0 ? text.slice(start) : text;
  const end = CLOSING.exec(from);
  const cut = end ? from.slice(0, end.index + end[0].length) : from;
  return cut
    .replace(/\*\*|__|^#+\s*/gm, "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** The text of a letter file (.md, .txt, .html as the CV build writes it, or .pdf); throws when pdftotext fails. */
export function letterText(file: string): string {
  const ext = extname(file);
  if (ext === ".pdf") {
    const r = spawnSync("pdftotext", [file, "-"], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`pdftotext ${file}: ${r.stderr.trim()}`);
    return body(r.stdout);
  }
  const raw = readFileSync(file, "utf8");
  if (ext !== ".html") return body(raw);
  // The build's letter: everything between the salutation and the signature is the letter itself.
  const start = raw.indexOf('class="letter-salutation"');
  const end = raw.indexOf('class="letter-signature"');
  const part = start >= 0 ? raw.slice(raw.lastIndexOf("<", start), end > start ? end : undefined) : raw;
  const text = part
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return body(text);
}
