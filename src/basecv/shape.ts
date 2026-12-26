// What a base CV holds and how a line of it points back at the profile. Owns the shape and the
// entry references; it stores nothing and asks no model.

import { z } from "zod";

import type { Profile } from "../profile/profile.ts";

const text = z.string().trim().max(400).default("");

/** A line of a base CV. `from` is the reference of the profile entry it is told from; `id` stays the same through every version. */
export const bulletShape = z.strictObject({ id: z.string().regex(/^b\d+$/), text: z.string().trim().min(1).max(400), from: z.string().min(1) });
export type Bullet = z.output<typeof bulletShape>;

const bullets = z.array(bulletShape).max(12).default([]);

const skill = z.string().trim().min(1).max(100);
export const skillGroupShape = z.strictObject({ name: z.string().trim().min(1).max(60), skills: z.array(skill).max(80) });
export type SkillGroup = z.output<typeof skillGroupShape>;

export const contentShape = z.strictObject({
  headline: z.string().trim().max(120).default(""),
  summary: z.string().trim().max(1200).default(""),
  experience: z.array(z.strictObject({ ref: z.string(), employer: text, title: text, location: text, start: text, end: text, bullets })).max(30).default([]),
  projects: z.array(z.strictObject({ ref: z.string(), title: text, link: text, start: text, end: text, bullets })).max(30).default([]),
  education: z.array(z.strictObject({ ref: z.string(), degree: text, school: text, location: text, start: text, end: text, grade: text })).max(20).default([]),
  skills: z.array(skill).max(80).default([]),
  /** The headings the skills are printed under. Only names: a skill listed here counts while `skills` holds it. */
  skill_groups: z.array(skillGroupShape).max(12).default([]),
  languages: z.array(z.strictObject({ name: text, level: text })).max(30).default([]),
  certificates: z.array(z.strictObject({ name: text, issuer: text, date: text })).max(50).default([]),
  /** The German of the lines above, each by its English text, so that rewording the English leaves none that no longer fits. */
  german: z.array(z.strictObject({ text: z.string().min(1).max(1200), german: z.string().trim().min(1).max(1200) })).max(300).default([]),
});
export type Content = z.output<typeof contentShape>;

export const SECTIONS = ["experience", "projects"] as const;
export type Section = (typeof SECTIONS)[number];

/** The reference of a profile entry: its id when it has one, else its place in the list, so a base CV and a model can name it. */
export function refOf(section: Section | "education", entry: { id: string }, index: number): string {
  return `${section}:${entry.id || `#${index}`}`;
}

/** The profile entry a reference names, or null when the profile has none. */
export function entryOf(profile: Profile, ref: string): { section: Section | "education"; index: number } | null {
  const [section, key = ""] = ref.split(/:(.*)/s, 2) as [string, string | undefined];
  if (section !== "experience" && section !== "projects" && section !== "education") return null;
  const list: { id: string }[] = profile[section];
  const index = key.startsWith("#") ? Number(key.slice(1)) : list.findIndex((e) => e.id === key);
  return Number.isInteger(index) && index >= 0 && index < list.length && (key.startsWith("#") ? true : list[index]!.id === key) ? { section, index } : null;
}

/** Groups with each skill once, in the first group that names it, and no group left empty. */
export function tidyGroups(groups: SkillGroup[]): SkillGroup[] {
  const seen = new Set<string>();
  const once = (s: string): boolean => !seen.has(s.toLowerCase()) && Boolean(seen.add(s.toLowerCase()));
  return groups.map((g) => ({ name: g.name, skills: g.skills.filter(once) })).filter((g) => g.skills.length > 0);
}

/**
 * Skills under the base CV's headings, in the order given: the group of the first skill comes first, and
 * those in no group come last under `other`. Without any group they all stand under `all`.
 */
export function groupedSkills(content: Pick<Content, "skill_groups">, skills: string[], { all, other }: { all: string; other: string }): SkillGroup[] {
  if (skills.length === 0) return [];
  const nameOf = new Map(content.skill_groups.flatMap((g) => g.skills.map((s) => [s.toLowerCase(), g.name] as const)));
  const groups = new Map<string, string[]>();
  const rest: string[] = [];
  for (const s of skills) {
    const name = nameOf.get(s.toLowerCase());
    if (name === undefined) rest.push(s);
    else groups.set(name, [...(groups.get(name) ?? []), s]);
  }
  const named = [...groups].map(([name, list]) => ({ name, skills: list }));
  return rest.length === 0 ? named : [...named, { name: named.length ? other : all, skills: rest }];
}

/** A name turned into the id of its role family: "AI engineer" is "ai-engineer". */
export function familyId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
