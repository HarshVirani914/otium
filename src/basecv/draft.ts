// How a base CV is drafted: the prompt the writer role gets, and the code that turns its answer
// into a base CV. The model proposes a headline, a summary, bullets and skills; the code copies
// every employer, title, school and date from the profile and keeps only what points at it.

import type { Profile } from "../profile/profile.ts";
import { contentShape, entryOf, refOf, tidyGroups, type Bullet, type Content, type Section } from "./shape.ts";

export interface Family {
  name: string;
  titles: string[];
}

const span = (start: string, end: string): string => (start || end ? `${start || "?"} to ${end || "now"}` : "");

/** The prompt for one role family: the profile's entries with their references, and the answer asked for. No form details are in it. */
export function draftPrompt(profile: Profile, family: Family): string {
  const lines = (section: Section, list: { id: string; what: string; skills: string[] }[], name: (i: number) => string) =>
    list.map((e, i) => `[${refOf(section, e, i)}] ${name(i)}${e.what ? `\n  ${e.what.replace(/\n+/g, " ")}` : ""}${e.skills.length ? `\n  Skills: ${e.skills.join(", ")}` : ""}`);
  return [
    `You write the base CV for one role family: "${family.name}"${family.titles.length ? ` (titles: ${family.titles.join(", ")})` : ""}.`,
    "Use only the facts below. Write a short headline, a summary of two sentences at most, and bullets for the entries that fit this role family.",
    "Every bullet names the entry it comes from in `from`, exactly as written in brackets. A bullet with no `from`, or a `from` that is not an entry below, is discarded. Do not write employers, titles or dates: they are copied from the profile.",
    "Skills: only skills listed under Skills below, in four to six groups with short names a recruiter knows, such as Languages, Backend or Cloud and DevOps. Take the ones this role family asks for, about 20 to 30 in all, the strongest group first, and leave out the rest: a long list of everything hides what matters.",
    "",
    "Experience:",
    ...lines("experience", profile.experience, (i) => `${profile.experience[i]!.title}, ${profile.experience[i]!.company} (${span(profile.experience[i]!.start, profile.experience[i]!.end)})`),
    "",
    "Projects:",
    ...lines("projects", profile.projects, (i) => `${profile.projects[i]!.title} (${span(profile.projects[i]!.start, profile.projects[i]!.end)})`),
    "",
    `Skills: ${profile.skills.join(", ")}`,
    "",
    'Answer with one JSON object and nothing else: {"headline": string, "summary": string, "experience": [{"ref": string, "bullets": [{"text": string, "from": string}]}], "projects": [same], "skills": [{"group": string, "skills": [string]}]}',
  ].join("\n");
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export interface Built {
  content: Content;
  /** Bullets and skills the model proposed that the profile does not back. */
  dropped: number;
}

/** A base CV from the profile and the writer's answer; what the answer cannot be traced to the profile is counted and left out. */
export function buildContent(profile: Profile, answer: Obj): Built {
  let dropped = 0;
  let next = 1;
  const take = (section: Section, list: unknown): { ref: string; bullets: Bullet[] }[] => {
    const seen = new Set<string>();
    const out: { ref: string; bullets: Bullet[] }[] = [];
    for (const item of arr(list)) {
      const given = obj(item);
      const ref = str(given["ref"]);
      const bullets = arr(given["bullets"]).map(obj);
      const found = entryOf(profile, ref);
      if (!found || found.section !== section || seen.has(ref)) {
        dropped += bullets.length;
        continue;
      }
      seen.add(ref);
      const kept: Bullet[] = [];
      for (const b of bullets) {
        const text = str(b["text"]);
        if (text === "" || str(b["from"]) !== ref || kept.some((k) => k.text === text)) dropped++;
        else kept.push({ id: "", text, from: ref });
      }
      out.push({ ref, bullets: kept });
    }
    return out;
  };
  const experience = take("experience", answer["experience"]);
  const projects = take("projects", answer["projects"]);
  const known = new Map(profile.skills.map((s) => [s.toLowerCase(), s]));
  const skills: string[] = [];
  const backed = (list: unknown[]): string[] =>
    list.flatMap((s) => {
      const hit = known.get(str(s).toLowerCase());
      if (hit && !skills.includes(hit)) {
        skills.push(hit);
        return [hit];
      }
      dropped++;
      return [];
    });
  const groups = [];
  for (const item of arr(answer["skills"])) {
    // A model that names a bare skill still has it kept, in no group.
    if (typeof item === "string") backed([item]);
    else {
      const name = str(obj(item)["group"]).slice(0, 60);
      const kept = backed(arr(obj(item)["skills"]));
      if (name) groups.push({ name, skills: kept });
    }
  }
  const number = (bullets: Bullet[]): Bullet[] => bullets.map((b) => ({ ...b, id: `b${next++}` }));
  const content = contentShape.parse({
    headline: str(answer["headline"]),
    summary: str(answer["summary"]),
    experience: experience.map(({ ref, bullets }) => {
      const e = profile.experience[entryOf(profile, ref)!.index]!;
      return { ref, employer: e.company, title: e.title, location: e.location, start: e.start, end: e.end, bullets: number(bullets) };
    }),
    projects: projects.map(({ ref, bullets }) => {
      const p = profile.projects[entryOf(profile, ref)!.index]!;
      return { ref, title: p.title, link: p.link, start: p.start, end: p.end, bullets: number(bullets) };
    }),
    education: profile.education.map((e, i) => ({ ref: refOf("education", e, i), degree: e.degree, school: e.school, location: e.location, start: e.start, end: e.end, grade: e.grade })),
    skills,
    skill_groups: tidyGroups(groups).slice(0, 12),
    languages: profile.languages,
    certificates: profile.certifications.map((c) => ({ name: c.name, issuer: c.issuer, date: c.date })),
  });
  return { content, dropped };
}
