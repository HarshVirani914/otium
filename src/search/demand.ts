// How often the jobs of the list ask for each of the user's skills. Counts only what the user has:
// other words of a posting that look like a tool are mostly not one. Reads only; owns no table.

import type { DatabaseSync } from "node:sqlite";

import { skillForms } from "../profile/skills.ts";
import type { Fit } from "./fits.ts";

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches a skill by any of its names. A name of one or two letters is a word of its own in many texts ("to go"), so its capitals count. */
function namesSkill(skill: string): (text: string) => boolean {
  const short = skill.length <= 2;
  const names = (short ? [skill] : skillForms(skill)).map(escaped).join("|");
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names})(?![\\p{L}\\p{N}+#])`, short ? "u" : "iu");
  return (text) => pattern.test(text);
}

/** Per skill, how many open jobs first seen since then name it, among those that fit a saved search; in the order given. */
export function skillsAsked(db: DatabaseSync, skills: string[], since: string): { jobs: number; skills: { skill: string; jobs: number }[] } {
  const rows = db
    .prepare("SELECT j.fits, t.title, t.body FROM found_jobs j JOIN found_text t ON t.rowid = j.number WHERE j.closed = 0 AND j.fits IS NOT NULL AND j.first_seen >= ? AND EXISTS (SELECT 1 FROM found_links l WHERE l.job = j.number AND l.gone = 0)")
    .all(since) as { fits: string; title: string; body: string }[];
  const texts = rows.filter((r) => (JSON.parse(r.fits) as Fit[]).some((f) => f.reason === null)).map((r) => `${r.title}\n${r.body}`);
  return { jobs: texts.length, skills: skills.map((skill) => ({ skill, jobs: texts.filter(namesSkill(skill)).length })) };
}
