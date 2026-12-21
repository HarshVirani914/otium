// Writes an application's CV and cover letter from the profile: one model call to write both, one
// to read them against the profile. Saves them as cv.json and cover-letter.json, the pages the
// build renders. It calls no model of its own; titles, employers and dates are copied by code.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

import { labels } from "../cv/render.ts";
import { profileText, type Profile } from "../profile/profile.ts";
import { briefSection, type BriefPoint } from "./brief.ts";
import { unknownNumbers } from "./checks.ts";

type Ask = (prompt: string) => Promise<string>;
type Lang = "en" | "de";

export interface DocumentsGiven {
  profile: Profile;
  posting: string;
  company: string;
  brief: BriefPoint[];
  cvLang: Lang;
  /** The letter's language; null when the application takes no cover letter. */
  letter: Lang | null;
  /** The user data directory, where the photo is. */
  dataDir: string;
  /** The date on the letter, as YYYY-MM-DD. */
  date: string;
}

const text = z.string().transform((t) => t.replace(/\s+/g, " ").trim()).pipe(z.string().min(1));
const letterShape = z.object({ salutation: text, paragraphs: z.array(text).min(1), closing: text });
const answerShape = z.object({
  headline: text,
  summary: text,
  entries: z.array(z.object({ id: z.string(), bullets: z.array(text).default([]) })).default([]),
  skills: z.array(z.object({ group: text, items: z.array(text) })).default([]),
  letter: letterShape.nullish(),
});
export type Answer = z.output<typeof answerShape>;

const checkShape = z.object({ fixes: z.array(z.object({ old: z.string().min(1), new: z.string() })).default([]), problems: z.array(z.string()).default([]) });

export interface Documents {
  headline: string;
  summary: string;
  sections: { id: string; bullets: string[] }[];
  /** The whole letter, greeting to closing; null without one. */
  letter: string | null;
  /** Numbers the profile and posting do not hold; each holds the job for the user. */
  numbers: string[];
  /** What the second reading could not fix, or why it could not be done. */
  problems: string[];
}

const filled = (template: string, parts: Record<string, string>): string =>
  readFileSync(new URL(template, import.meta.url), "utf8").replace(/\{\{(\w+)\}\}/g, (whole, key: string) => parts[key] ?? whole);

const language = (lang: Lang): string => (lang === "de" ? "German" : "English");

/** The profile with an id on every entry the CV may show, for the model to choose by. */
function numbered(p: Profile): string {
  const tagged = <T extends object>(prefix: string, list: T[]): (T & { id: string })[] => list.map((e, i) => ({ id: `${prefix}${i + 1}`, ...e }));
  const { forms: _, ...shown } = p;
  const { email: _e, phone: _p, ...about } = p.about;
  return JSON.stringify({ ...shown, about, experience: tagged("job", p.experience), projects: tagged("project", p.projects), research: tagged("research", p.research) }, null, 1);
}

export function documentsPrompt({ profile, posting, brief, cvLang, letter }: DocumentsGiven): string {
  return filled("./documents-prompt.md", {
    profile: numbered(profile),
    posting: posting.trim(),
    company_brief: briefSection(brief),
    cv_language: language(cvLang),
    letter_task: letter
      ? `Write it in ${language(letter)}, about 250 to 350 words. German uses "Sie". Open with what this hire is needed for (a need in the company notes, else the posting's main task) and how this candidate's evidence meets it, answer the main requirements with evidence, name one honest gap if there is a clear one, and end with start date, hours and location as far as the posting asks. Plain, specific, first person. No web address, demo link, GitHub or LinkedIn handle anywhere in it: the CV carries the contact links.`
      : "This application takes no cover letter: set `letter` to null.",
  });
}

/** A model may fence its JSON or say a word around it; throws when what is left is not the asked form. */
export function jsonIn<T extends z.ZodType>(answer: string, shape: T, who: string): z.output<T> {
  try {
    return shape.parse(JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)));
  } catch {
    throw new Error(`the ${who}'s answer is not in the asked form: ${answer.slice(0, 200)}`);
  }
}

const wordsOf = (a: Answer): string =>
  [a.headline, a.summary, ...a.entries.flatMap((e) => e.bullets), ...(a.letter ? [a.letter.salutation, ...a.letter.paragraphs, a.letter.closing] : [])].join("\n\n");

/** The text with each fix applied to whatever line holds its old sentence. */
function fixed(a: Answer, fixes: { old: string; new: string }[]): Answer {
  const fix = (s: string): string => fixes.reduce((out, f) => out.replace(f.old, () => f.new), s);
  return {
    ...a,
    headline: fix(a.headline),
    summary: fix(a.summary),
    entries: a.entries.map((e) => ({ ...e, bullets: e.bullets.map(fix).filter(Boolean) })),
    letter: a.letter && { salutation: a.letter.salutation, paragraphs: a.letter.paragraphs.map(fix).filter(Boolean), closing: a.letter.closing },
  };
}

const handle = (url: string): string => url.replace(/\/+$/, "").split("/").pop() ?? "";

function contactOf(p: Profile, dataDir: string) {
  const { name, email, phone, city, linkedin, github, website, photo } = p.about;
  const file = photo ? join(dataDir, photo) : "";
  return {
    name, email, phone, location: city, city: city.split(",")[0] ?? "",
    linkedin: handle(linkedin), linkedin_url: linkedin,
    github: handle(github), github_url: github,
    portfolio: website,
    photo: file && existsSync(file) ? pathToFileURL(file).href : null,
    photo_alt: name,
  };
}

const educationOf = (p: Profile) =>
  p.education.map((e) => ({ degree: e.degree, institution: e.school, location: e.location, start_date: e.start, end_date: e.end, grade: e.grade || null, key_modules: [] }));

const languagesOf = (p: Profile) => p.languages.map((l) => ({ language: l.name, display: l.level }));

/** "2025-10" as "Oct 2025"; free text such as "Summer semester 2025" stays. */
const monthIn = (lang: Lang, date: string): string => {
  const m = /^(\d{4})-(\d{2})$/.exec(date);
  return m ? `${labels(lang).months[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : date;
};

const period = (lang: Lang, start: string, end: string): string =>
  [start, end].filter((d, i, all) => d && all.indexOf(d) === i).map((d) => monthIn(lang, d)).join(" – ");

/** The CV page: what the model chose and wrote, around the facts code copies from the profile. */
export function cvView(p: Profile, a: Answer, company: string, lang: Lang, dataDir: string) {
  const bulletsOf = new Map(a.entries.map((e) => [e.id, e.bullets]));
  const rank = new Map(a.entries.map((e, i) => [e.id, i]));
  const chosen = <T>(prefix: string, list: T[]): (T & { bullets: string[] })[] =>
    a.entries
      .filter((e) => e.id.startsWith(prefix) && list[Number(e.id.slice(prefix.length)) - 1])
      .map((e) => ({ ...list[Number(e.id.slice(prefix.length)) - 1]!, bullets: e.bullets }));
  const research = chosen("research", p.research);
  const thesis = research.find((r) => /^(thesis|master|bachelor)/i.test(r.title));
  // A skill the profile does not name never reaches the page.
  const own = new Set([...p.skills, ...[...p.experience, ...p.projects].flatMap((e) => e.skills)].map((s) => s.toLowerCase()));
  return {
    meta: { lang, company },
    contact: contactOf(p, dataDir),
    headline: a.headline,
    summary: a.summary,
    // Every job is shown, newest first as the profile lists them: a gap would raise a question.
    experience: p.experience
      .map((e, i) => ({ title: e.title, company: e.company, location: e.location, start_date: e.start, end_date: e.end, bullets: bulletsOf.get(`job${i + 1}`) ?? [] }))
      .sort((x, y) => y.start_date.localeCompare(x.start_date)),
    projects: chosen("project", p.projects)
      .sort((x, y) => (rank.get(`project${p.projects.indexOf(x) + 1}`) ?? 0) - (rank.get(`project${p.projects.indexOf(y) + 1}`) ?? 0))
      .slice(0, 3)
      .map((e) => ({ name: e.title, subtitle: period(lang, e.start, e.end), link: e.link, bullets: e.bullets, tech: e.skills.slice(0, 8).join(", ") })),
    projects_heading: null,
    thesis: thesis ? { title: thesis.title, meta: period(lang, thesis.start, thesis.end), bullets: thesis.bullets } : null,
    research: research.filter((r) => r !== thesis).map((r) => r.title),
    education: educationOf(p),
    languages: languagesOf(p),
    sidebar: {
      show: ["research"],
      skills: a.skills.map((g) => ({ group: g.group, items: g.items.filter((s) => own.has(s.toLowerCase())) })).filter((g) => g.items.length > 0),
      certifications: p.certifications.map((c) => ({ name: c.name, issuer: c.issuer, date_display: monthIn(lang, c.date), url: c.link })),
      awards: p.awards.map((w) => ({ title: w.name, org: w.issuer, year: w.date, url: w.link })),
      availability: [],
    },
  };
}

export function letterView(p: Profile, letter: NonNullable<Answer["letter"]>, company: string, lang: Lang, date: string, dataDir: string) {
  return {
    meta: { lang, company },
    contact: contactOf(p, dataDir),
    education: educationOf(p),
    languages: languagesOf(p),
    recipient: { org: company, salutation_line: letter.salutation },
    date,
    subject: "",
    sidebar_bewerbung: [],
    body: { blocks: letter.paragraphs.map((t) => ({ text: t })) },
    closing: letter.closing,
  };
}

/**
 * Writes cv.json, and cover-letter.json when a letter is wanted, into `appDir`. Throws when the
 * writer's answer cannot be used; a failed second reading is a problem on the result instead,
 * so the user reads what nobody else did.
 */
export async function writeDocuments(appDir: string, given: DocumentsGiven, ask: Ask): Promise<Documents> {
  const { profile, posting, company, letter } = given;
  let answer = jsonIn(await ask(documentsPrompt(given)), answerShape, "writer");
  if (letter && !answer.letter) throw new Error("the writer wrote no cover letter");
  if (!letter) answer = { ...answer, letter: null };
  // The page prints the name under the closing, so one the writer signed would show twice.
  if (answer.letter && profile.about.name) answer.letter.closing = answer.letter.closing.replace(profile.about.name, "").trim();

  const facts = profileText(profile);
  const sources = [facts, posting, ...given.brief.map((b) => b.text)];
  const numbersOf = (a: Answer): string[] => unknownNumbers(wordsOf(a), sources).map((n) => `the number ${n.number} is not in your profile: “…${n.context}…”`);
  let problems: string[];
  try {
    const check = filled("./documents-check-prompt.md", { facts, posting: posting.trim(), company_brief: briefSection(given.brief), text: wordsOf(answer), numbers: numbersOf(answer).join("\n") || "(none)" });
    const said = jsonIn(await ask(check), checkShape, "second reading");
    const missing = said.fixes.filter((f) => !wordsOf(answer).includes(f.old));
    answer = fixed(answer, said.fixes);
    problems = [...said.problems, ...missing.map((f) => `this should be changed and could not be: “${f.old}”`)];
  } catch (error) {
    problems = [`nobody read it against your profile: ${(error as Error).message}`];
  }

  writeFileSync(join(appDir, "cv.json"), JSON.stringify(cvView(profile, answer, company, given.cvLang, given.dataDir), null, 2));
  const letterFile = join(appDir, "cover-letter.json");
  if (letter && answer.letter) writeFileSync(letterFile, JSON.stringify(letterView(profile, answer.letter, company, letter, given.date, given.dataDir), null, 2));
  else rmSync(letterFile, { force: true });
  return {
    headline: answer.headline,
    summary: answer.summary,
    sections: answer.entries,
    letter: answer.letter ? [answer.letter.salutation, ...answer.letter.paragraphs, answer.letter.closing].join("\n\n") : null,
    // Checked after the fixes, so a fix cannot bring a new number in.
    numbers: numbersOf(answer),
    problems,
  };
}
