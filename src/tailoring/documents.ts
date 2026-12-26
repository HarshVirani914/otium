// The CV and cover letter pages: what a writer chose and wrote, around the facts code copies from
// the profile. Renders nothing and calls no model; titles, employers and dates are copied by code.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

import { labels } from "../cv/render.ts";
import type { Profile } from "../profile/profile.ts";

type Lang = "en" | "de";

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

/** A model may fence its JSON or say a word around it; throws when what is left is not the asked form. */
export function jsonIn<T extends z.ZodType>(answer: string, shape: T, who: string): z.output<T> {
  try {
    return shape.parse(JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)));
  } catch {
    throw new Error(`the ${who}'s answer is not in the asked form: ${answer.slice(0, 200)}`);
  }
}

const handle = (url: string): string => url.replace(/\/+$/, "").split("/").pop() ?? "";

function contactOf(p: Profile, dataDir: string, say: Say) {
  const city = say(p.about.city);
  const { name, email, phone, linkedin, github, website, photo } = p.about;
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

const educationOf = (p: Profile, say: Say) =>
  p.education.map((e) => ({ degree: say(e.degree), institution: e.school, location: say(e.location), start_date: e.start, end_date: e.end, grade: say(e.grade) || null, key_modules: [] }));

/** Says a text of the profile in the document's language. */
type Say = (text: string) => string;
const asItIs: Say = (t) => t;

const languagesOf = (p: Profile, say: Say) => p.languages.map((l) => ({ language: say(l.name), display: say(l.level) }));

/** "2025-10" as "Oct 2025"; free text such as "Summer semester 2025" stays. */
const monthIn = (lang: Lang, date: string): string => {
  const m = /^(\d{4})-(\d{2})$/.exec(date);
  return m ? `${labels(lang).months[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : date;
};

const period = (lang: Lang, start: string, end: string): string =>
  [start, end].filter((d, i, all) => d && all.indexOf(d) === i).map((d) => monthIn(lang, d)).join(" – ");

/** The CV page: what the model chose and wrote, around the facts code copies from the profile; `say` puts those into the page's language. */
export function cvView(p: Profile, a: Answer, company: string, lang: Lang, dataDir: string, say: Say = asItIs) {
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
    contact: contactOf(p, dataDir, say),
    headline: a.headline,
    summary: a.summary,
    // Every job is shown, newest first as the profile lists them: a gap would raise a question.
    experience: p.experience
      .map((e, i) => ({ title: say(e.title), company: e.company, location: say(e.location), start_date: e.start, end_date: e.end, bullets: bulletsOf.get(`job${i + 1}`) ?? [] }))
      .sort((x, y) => y.start_date.localeCompare(x.start_date)),
    projects: chosen("project", p.projects)
      .sort((x, y) => (rank.get(`project${p.projects.indexOf(x) + 1}`) ?? 0) - (rank.get(`project${p.projects.indexOf(y) + 1}`) ?? 0))
      .slice(0, 3)
      .map((e) => ({ name: say(e.title), subtitle: period(lang, e.start, e.end), link: e.link, bullets: e.bullets, tech: e.skills.slice(0, 8).join(", ") })),
    projects_heading: null,
    thesis: thesis ? { title: thesis.title, meta: period(lang, thesis.start, thesis.end), bullets: thesis.bullets } : null,
    research: research.filter((r) => r !== thesis).map((r) => r.title),
    education: educationOf(p, say),
    languages: languagesOf(p, say),
    sidebar: {
      show: ["research"],
      skills: a.skills.map((g) => ({ group: g.group, items: g.items.filter((s) => own.has(s.toLowerCase())) })).filter((g) => g.items.length > 0),
      certifications: p.certifications.map((c) => ({ name: c.name, issuer: c.issuer, date_display: monthIn(lang, c.date), url: c.link })),
      awards: p.awards.map((w) => ({ title: w.name, org: w.issuer, year: w.date, url: w.link })),
      availability: [],
    },
  };
}

export function letterView(p: Profile, letter: NonNullable<Answer["letter"]>, company: string, lang: Lang, date: string, dataDir: string, say: Say = asItIs) {
  return {
    meta: { lang, company },
    contact: contactOf(p, dataDir, say),
    education: educationOf(p, say),
    languages: languagesOf(p, say),
    recipient: { org: company, salutation_line: letter.salutation },
    date,
    subject: "",
    sidebar_bewerbung: [],
    body: { blocks: letter.paragraphs.map((t) => ({ text: t })) },
    closing: letter.closing,
  };
}
