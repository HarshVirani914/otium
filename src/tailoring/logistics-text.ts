// The logistics of one application, written by code: start date, hours, availability, location
// and work permit, as a fixed paragraph in the letter's language, and the check that nothing the
// writer says about them differs. Owns those sentences and that check; reads the profile and the
// posting's facts, asks no model, and writes no file.

import { earliestStart } from "../discovery/logistics.ts";
import { logisticsOf } from "../profile/facts.ts";
import type { Profile } from "../profile/profile.ts";

export type Lang = "en" | "de";

/** What the posting says that the paragraph depends on; each part may be unknown. */
export interface PostingFacts {
  city?: string | undefined;
  workMode?: string | undefined;
  roleType?: string | undefined;
  hoursPerWeek?: number | null | undefined;
  durationMonths?: number | null | undefined;
  /** Whether the posting asks about work authorisation; the permit is stated only then. */
  permitAsked?: boolean | undefined;
}

/** The sentence of a letter about the work permit: the short statement, else the note when it is one short sentence; never a long note. */
function permitSentence(a: Profile["availability"]): string {
  const summary = a.permitSummary.trim();
  if (summary) return summary;
  const note = a.workPermit.trim();
  return note.length <= 160 && !/\n/.test(note) && sentencesOf(note).length <= 1 ? note : "";
}

export interface LogisticsFacts {
  /** The paragraph code adds to the letter; empty when the profile gives nothing to say. */
  paragraph: string;
  /** Where the user falls short of the posting, in English, for the writer to frame honestly. */
  gaps: string[];
  /** Full dates that may be named, as YYYY-MM-DD. */
  days: string[];
  /** Months that may be named, as YYYY-MM. */
  months: string[];
  /** Hours a week that may be named. */
  hours: number[];
  fullTime: boolean;
  relocates: boolean;
  /** Places the user lives or works in, lower case. */
  places: string[];
  permit: string;
}

const MONTHS = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
};
const ALL_MONTHS = [...MONTHS.en, ...MONTHS.de].map((m) => m.toLowerCase());

const pad = (n: number): string => String(n).padStart(2, "0");
const iso = (d: Date): string => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const dayIn = (lang: Lang, d: Date): string => (lang === "de" ? `${d.getUTCDate()}. ${MONTHS.de[d.getUTCMonth()]} ${d.getUTCFullYear()}` : `${d.getUTCDate()} ${MONTHS.en[d.getUTCMonth()]} ${d.getUTCFullYear()}`);
const monthIn = (lang: Lang, d: Date): string => `${MONTHS[lang][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const numbers = (text: string): number[] => [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** The logistics of one application on `date` (YYYY-MM-DD), from the profile and the posting. */
export function logisticsFor(profile: Profile, post: PostingFacts, lang: Lang, date: string): LogisticsFacts {
  const a = profile.availability;
  const de = lang === "de";
  const parts: string[] = [];
  const gaps: string[] = [];
  const days: string[] = [];
  const months: string[] = [];

  let start: Date | null = null;
  let until: Date | null = null;
  try {
    const l = logisticsOf(profile);
    start = earliestStart(l, new Date(`${date}T00:00:00Z`));
    until = l.studentUntil;
  } catch {
    // What the profile leaves unanswered is not stated.
  }
  if (start) {
    parts.push(de ? `Ich kann ab dem ${dayIn(lang, start)} beginnen.` : `I can start on ${dayIn(lang, start)}.`);
    days.push(iso(start));
    months.push(iso(start).slice(0, 7));
  }

  const semester = a.hoursSemester;
  const breaks = a.hoursBreaks;
  const given = numbers(a.hoursPerWeek);
  const hours = [...given, ...(semester === null ? [] : [semester]), ...(breaks === null ? [] : [breaks])];
  // Full-time is a fact only of someone with no cap: no student hours, no stated hours below a full week.
  // A student who can already take a full-time job says so for one; every other posting gets the student's hours.
  const fullTimeNow = a.enrolled && a.fullTimeNow && post.roleType === "full-time";
  const fullTime = fullTimeNow || (!a.enrolled && semester === null && (given.length === 0 || Math.max(...given) >= 35));
  const enrolled = !fullTimeNow && a.enrolled && until !== null && (start === null || start <= until);
  if (fullTimeNow) {
    parts.push(de ? "Ich kann in Vollzeit arbeiten." : "I can work full-time.");
  } else if (enrolled && semester !== null && breaks !== null) {
    parts.push(de ? `In der Vorlesungszeit kann ich ${semester} Stunden pro Woche arbeiten, in der vorlesungsfreien Zeit ${breaks} Stunden.` : `I can work ${semester} hours a week during term and ${breaks} hours a week in the breaks.`);
  } else if (given.length > 0 && !fullTime) {
    parts.push(de ? `Ich kann ${a.hoursPerWeek.trim()} Stunden pro Woche arbeiten.` : `I can work ${a.hoursPerWeek.trim()} hours a week.`);
  } else if (fullTime && post.roleType === "full-time") {
    parts.push(de ? "Ich kann in Vollzeit arbeiten." : "I can work full-time.");
  }
  if (until && a.enrolled) {
    months.push(iso(until).slice(0, 7));
    // Someone who can work full-time now is not limited by it, and the CV shows the degree's dates.
    if (!fullTimeNow) parts.push(enrolled ? (de ? `Als Student stehe ich bis ${monthIn(lang, until)} zur Verfügung.` : `I am available as a student until ${monthIn(lang, until)}.`) : de ? `Mein Studium endet im ${monthIn(lang, until)}.` : `My studies end in ${monthIn(lang, until)}.`);
  }

  const home = profile.about.city.split(",")[0]!.trim();
  const places = [...a.places, ...a.occasionalPlaces, ...home.split(/[,/]/)].map((p) => p.trim().toLowerCase()).filter(Boolean);
  const city = (post.city ?? "").trim();
  const atWork = city !== "" && a.places.some((p) => p.toLowerCase() === city.toLowerCase());
  if (post.workMode === "remote" && home) parts.push(de ? `Ich würde von ${home} aus remote arbeiten.` : `I would work remotely from ${home}.`);
  else if (city && atWork) parts.push(de ? `Ich wohne in Pendelnähe zu ${city}.` : `I live within commuting distance of ${city}.`);
  else if (city && post.workMode !== "remote" && !atWork && a.willRelocate) parts.push(de ? `Für die Stelle ziehe ich gern nach ${city}.` : `I am happy to relocate to ${city}.`);
  else if (city && post.workMode !== "remote" && !atWork) {
    if (home) parts.push(de ? `Ich wohne in ${home}.` : `I live in ${home}.`);
    gaps.push(`The job is in ${city} and the candidate does not relocate.`);
  }

  // Stated only when the posting asks, and then short: a long note holds limits that do not belong in a letter.
  const permit = post.permitAsked ? permitSentence(a) : "";
  if (permit) parts.push(sentence(permit));
  else if (post.permitAsked) gaps.push("The posting asks about work authorisation, and the profile has no short permit statement for a letter, so none is written. Do not state one.");

  if (enrolled && post.roleType === "full-time") gaps.push(`The posting is for a full-time role; the candidate is a student and can work ${a.hoursPerWeek || semester || "part-time"} hours a week.`);
  else if (!fullTime && post.hoursPerWeek && given.length > 0 && post.hoursPerWeek > Math.max(...given)) gaps.push(`The posting asks for ${post.hoursPerWeek} hours a week; the candidate can work ${a.hoursPerWeek}.`);
  if (until && a.enrolled && !fullTimeNow && start && post.durationMonths) {
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + post.durationMonths, start.getUTCDate() - 1));
    if (end > until) {
      months.push(iso(end).slice(0, 7));
      gaps.push(`The contract runs ${post.durationMonths} months, until ${monthIn("en", end)}; the candidate is available only until ${monthIn("en", until)}.`);
    }
  }

  return { paragraph: parts.join(" "), gaps, days, months, hours, fullTime, relocates: a.willRelocate, places, permit };
}

const NAMED = `(?:${ALL_MONTHS.join("|")})`;
const DATE_FORMS: [RegExp, (m: RegExpExecArray) => string][] = [
  [new RegExp(`(\\d{1,2})\\.?\\s+(${NAMED})\\s+(\\d{4})`, "gi"), (m) => `${m[3]}-${pad(ALL_MONTHS.indexOf(m[2]!.toLowerCase()) % 12 + 1)}-${pad(Number(m[1]))}`],
  [new RegExp(`(${NAMED})\\s+(\\d{1,2}),?\\s+(\\d{4})`, "gi"), (m) => `${m[3]}-${pad(ALL_MONTHS.indexOf(m[1]!.toLowerCase()) % 12 + 1)}-${pad(Number(m[2]))}`],
  [new RegExp(`(${NAMED})\\s+(\\d{4})`, "gi"), (m) => `${m[2]}-${pad(ALL_MONTHS.indexOf(m[1]!.toLowerCase()) % 12 + 1)}`],
  [/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g, (m) => `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`],
  [/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => `${m[1]}-${m[2]}-${m[3]}`],
  [/\b(\d{4})-(\d{2})\b/g, (m) => `${m[1]}-${m[2]}`],
  [/\b((?:19|20)\d{2})\b/g, (m) => m[1]!],
];

/** The dates a text names, as written and as YYYY-MM-DD, YYYY-MM or YYYY, each part of the text read once. */
export function datesIn(text: string): { raw: string; iso: string }[] {
  let rest = text;
  const found: { raw: string; iso: string }[] = [];
  for (const [form, normal] of DATE_FORMS) {
    rest = rest.replace(form, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      found.push({ raw: m[0], iso: normal(m) });
      return " ".repeat(m[0].length);
    });
  }
  return found;
}

/** Dates of a text that neither the logistics nor the sources (the base's own lines) hold. */
export function unknownDates(text: string, facts: LogisticsFacts, sources: string[]): string[] {
  const held = sources.join("\n");
  return datesIn(text).filter(({ iso: d }) => {
    if (d.length === 10) return !facts.days.includes(d);
    if (d.length === 7) return !facts.months.includes(d) && !held.includes(d) && !facts.days.some((x) => x.startsWith(d));
    return !held.includes(d) && ![...facts.days, ...facts.months].some((x) => x.startsWith(d));
  }).map((d) => d.raw);
}

const FULL = /\b(full[- ]?time|vollzeit)\b/i;
const HOURS = /(\d+(?:[.,]\d+)?)\s*[- ]?\s*(?:hours?|hrs?|h|stunden|std\.?)\b/gi;
const RELOCATE = /\b(relocat\w*|umzieh\w*|umzug|ziehe\b[^.]*\bnach)\b/i;
const NOT_RELOCATE = /\b(not|never|nicht|kein\w*)\b[^.]*\b(relocat\w*|umzieh\w*)|\b(relocat\w*|umzieh\w*)\b[^.]*\b(not|nicht)\b/i;
const PERMIT = /\b(work (?:permit|visa|authori[sz]ation)|right to work|visa|sponsorship|blue card|aufenthalts\w+|arbeitserlaubnis|arbeitsgenehmigung|visum)\b/i;
const LIVES = /\b(?:i (?:live|reside)|i am (?:based|living)|ich (?:wohne|lebe))\s+(?:in|near|bei|nahe)\s+([\p{Lu}][\p{L}-]+)/iu;

const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?])(?<!\d\.)\s+/).map((s) => s.trim()).filter(Boolean);

/** Whether a posting asks for a work permit, a visa or the right to work. */
export const asksPermit = (posting: string): boolean => PERMIT.test(posting);

/** What a text the writer wrote says about the user's logistics that the facts do not hold, one line each. */
export function logisticsProblems(text: string, facts: LogisticsFacts, sources: string[]): string[] {
  const out: string[] = [];
  for (const raw of unknownDates(text, facts, sources)) out.push(`the date “${raw}” is not one of your dates: only the start date and the end of your studies may be named`);
  for (const s of sentencesOf(text)) {
    const full = FULL.exec(s);
    if (full && !facts.fullTime) out.push(`it says “${full[0]}”, which your profile does not: “${s}”`);
    for (const m of s.matchAll(HOURS)) {
      const n = Number(m[1]!.replace(",", "."));
      if (!facts.hours.includes(n)) out.push(`it gives ${m[0]} a week, which is not your hours (${facts.hours.join(", ") || "none given"}): “${s}”`);
    }
    if (RELOCATE.test(s) && !NOT_RELOCATE.test(s) && !facts.relocates) out.push(`it says you relocate, which your profile does not: “${s}”`);
    const lives = LIVES.exec(s);
    if (lives && !facts.places.includes(lives[1]!.toLowerCase())) out.push(`it says you live in ${lives[1]}, which is not where your profile says: “${s}”`);
    if (PERMIT.test(s)) {
      const own = new Set(facts.permit.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
      const said = s.toLowerCase().match(/\p{L}{4,}/gu) ?? [];
      if (!said.some((w) => own.has(w))) out.push(`it states a work permit that your profile does not: “${s}”`);
    }
  }
  return out;
}
