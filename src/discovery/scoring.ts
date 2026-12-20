// Weighted scoring of the postings that pass the hard filters: must-have coverage, how well the
// job type and level fit a saved search, freshness and angle match, each from 0 to 1, weighted by
// the search settings. No kind of role scores higher by itself. The breakdown is kept with the job
// so the user can tune the weights.



import { ageDays, levelOf, roleType, type RoleType } from "./filters.ts";
import { germanRequirement, type GermanRequirement } from "./german.ts";
import type { Logistics } from "./logistics.ts";
import type { Posting } from "./posting.ts";
import type { SearchConfig } from "./search.ts";

export interface ScoreBreakdown {
  total: number;
  mustHaves: { score: number; weight: number; covered: string[]; missing: string[] };
  roleType: { score: number; weight: number; type: RoleType; tier: "job type and level" | "job type" | "other" };
  freshness: { score: number; weight: number; ageDays: number };
  angle: { score: number; weight: number; angle: string | null; keywords: string[] };
  german: GermanRequirement;
}

export class ProfileSkillsError extends Error {}

/** The names a skill goes by, lowercased: as written and without its detail ("AWS (S3, …)" -> "aws"). */
export function skillForms(entry: string): string[] {
  const short = entry.replace(/\s*\(.*\)$/, "").replace(/\s+\d.*$/, "").trim().toLowerCase();
  return short.length > 1 ? [entry.toLowerCase(), short] : [entry.toLowerCase()];
}

/** Scores a posting that passed the hard filters; the breakdown keeps each part with its weight. */
export function scorePosting(p: Posting, _l: Logistics, s: SearchConfig, skills: string[], now: Date): ScoreBreakdown {
  const w = s.weights;
  const mustHaves = { ...mustHaveCoverage(p.description, s, skills), weight: w.must_haves };
  const role = { ...roleTypeScore(p, s), weight: w.role_type };
  const age = ageDays(p, now);
  const freshness = { score: round(Math.max(0, 1 - age / s.freshnessDays)), weight: w.freshness, ageDays: age };
  const angle = { ...angleMatch(p, s), weight: w.angle };
  const total = round(
    mustHaves.score * w.must_haves + role.score * w.role_type + freshness.score * w.freshness + angle.score * w.angle,
  );
  return { total, mustHaves, roleType: role, freshness, angle, german: germanRequirement(p.description) };
}

// --- must-have coverage -----------------------------------------------------------

const REQUIREMENT_HEADING =
  /requirements|qualifications|what you bring|what you(?:'ll)? need|what we(?:'re| are) looking for|your profile|who you are|about you|you have|must[- ]haves?|your skills|anforderungen|qualifikationen|dein profil|ihr profil|das bringst du mit|was du mitbringst|was sie mitbringen|deine skills|du bringst mit/i;
const OTHER_HEADING =
  /nice[- ]to[- ]haves?|bonus|plus points|what we offer|we offer|benefits|why join|about us|your tasks|what you(?:'ll)? do|responsibilities|wir bieten|das bieten wir|deine aufgaben|ihre aufgaben|über uns|was dich erwartet|von vorteil/i;
const WISH = /\b(?:ideally|idealerweise|preferably|vorzugsweise|wünschenswert|von vorteil|(?:is|are|ist|sind) (?:a|ein) plus|ein plus|nice to have|bonus|optional)\b/i;

/** The requirement lines of a description: its requirements section, or all of it when it has none. */
function requirementLines(description: string): string[] {
  const lines = description.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  const isHeading = (line: string, pattern: RegExp): boolean => line.length <= 80 && pattern.test(line);
  const section: string[] = [];
  let inside = false;
  let found = false;
  for (const line of lines) {
    if (isHeading(line, REQUIREMENT_HEADING) && !isHeading(line, OTHER_HEADING)) {
      inside = true;
      found = true;
      continue;
    }
    if (inside && isHeading(line, OTHER_HEADING)) inside = false;
    if (inside) section.push(line);
  }
  return (found ? section : lines).filter((l) => !WISH.test(l));
}

function mustHaveCoverage(description: string, s: SearchConfig, skills: string[]): { score: number; covered: string[]; missing: string[] } {
  const have = new Set([...skills, ...s.alsoCovered.map((t) => t.toLowerCase())]);
  const vocabulary = new Set([...have, ...s.knownTerms.map((t) => t.toLowerCase())]);
  const text = requirementLines(description).join("\n");
  const named = [...vocabulary].filter((t) => hasTerm(text, t));
  // "PostgreSQL" also names "SQL" only as a separate word, so drop terms inside a longer named term.
  const terms = named.filter((t) => !named.some((o) => o !== t && o.includes(t) && hasTerm(o, t)));
  const covered = terms.filter((t) => have.has(t)).sort();
  const missing = terms.filter((t) => !have.has(t)).sort();
  const score = terms.length === 0 ? 0.5 : round(covered.length / terms.length);
  return { score, covered, missing };
}

// --- role type ------------------------------------------------------------------

/** How well the posting's job type and level fit the best of the saved searches; a type no search asks for scores `other`. */
function roleTypeScore(p: Posting, s: SearchConfig): { score: number; type: RoleType; tier: ScoreBreakdown["roleType"]["tier"] } {
  const type = roleType(p);
  const level = levelOf(p);
  const fits = s.saved.filter((search) => search.jobTypes.length === 0 || search.jobTypes.includes(type));
  if (fits.length === 0) return { score: s.roleTypeScores.other, type, tier: "other" };
  // A level the posting states and a search does not ask for counts less; an unstated level costs nothing.
  const levelFits = fits.some((search) => level === null || search.levels.length === 0 || search.levels.includes(level));
  return levelFits ? { score: s.roleTypeScores.match, type, tier: "job type and level" } : { score: round(s.roleTypeScores.match * 0.7), type, tier: "job type" };
}

// --- angle match ------------------------------------------------------------------

function angleMatch(p: Posting, s: SearchConfig): { score: number; angle: string | null; keywords: string[] } {
  let best: { points: number; angle: string; keywords: string[] } | null = null;
  for (const [angle, keywords] of Object.entries(s.angleKeywords)) {
    let points = 0;
    const hits: string[] = [];
    for (const k of keywords) {
      if (hasTerm(p.title, k)) points += 3;
      else if (hasTerm(p.description, k)) points += 1;
      else continue;
      hits.push(k);
    }
    if (points > 0 && (!best || points > best.points)) best = { points, angle, keywords: hits };
  }
  if (!best) return { score: 0, angle: null, keywords: [] };
  return { score: round(Math.min(1, best.points / s.angleFullAt)), angle: best.angle, keywords: best.keywords };
}

// --- helpers --------------------------------------------------------------------------

/** Whole-term match, ignoring case: not preceded or followed by a letter or digit. */
function hasTerm(text: string, term: string): boolean {
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(text);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
