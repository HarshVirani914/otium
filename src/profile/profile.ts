// The profile: everything Otium knows about the user, as the one form they fill in, and the
// plain text a model is shown of it. Owns the shape; it stores nothing and reads no file.

import { z } from "zod";

import { SOURCES } from "../jobs/posting.ts";
import { CURRENCIES, GERMAN_LEVELS, LANGUAGES, PAY_PERIODS, WORK_MODES } from "../jobs/terms.ts";
import { SITES } from "../pacing/config.ts";

const days = z.number().int().min(0).max(365);
const hours = z.number().int().min(0).max(80);
const line = z.string().trim().max(300).default("");
const long = z.string().trim().max(8000).default("");
const list = z.array(z.string().trim().min(1).max(300)).max(200).default([]);
/** Usually "2025-10", but free text such as "since spring 2025" is kept; an empty end means it is still going on. */
const month = line;

/** Keeps the name a library item or an earlier file points at; empty for an entry added in the dashboard. */
const id = line;

/** A name an earlier Otium gave this job; kept so that a profile saved then still loads. */
const story = line;

export const experience = z.strictObject({ id, story, title: line, company: line, location: line, start: month, end: month, what: long, skills: list });
export const project = z.strictObject({ id, title: line, link: line, start: month, end: month, what: long, skills: list });
export const education = z.strictObject({
  id,
  degree: line,
  school: line,
  location: line,
  start: month,
  end: month,
  grade: line,
  what: long,
  field: line,
  /** When a degree still in progress is expected to end. */
  expectedEnd: month,
  /** What forms in German show for the same degree, school and grade. */
  degreeDe: line,
  schoolDe: line,
  gradeDe: line,
});
/** A thesis or a paper: kept apart from projects, so neither is written up as the other. */
const research = z.strictObject({ id, title: line, link: line, start: month, end: month, what: long });

/** A certificate or an award, with the page that proves it. */
export const credential = z.strictObject({ id, name: line, issuer: line, date: month, link: z.string().trim().max(1000).default("") });

/** The kinds of job a search can ask for; "working-student" is one of them, never the default. */
export const JOB_TYPES = ["full-time", "part-time", "working-student", "internship", "contract"] as const;
export const LEVELS = ["entry", "junior", "mid", "senior", "lead"] as const;
export const WORKPLACES = ["onsite", "hybrid", "remote"] as const;

/** Where a job of the list can have been found. */
export const FOUND_IN = [...SOURCES, ...SITES] as const;
/** The filters on a fact a posting may leave out. */
export const OPEN_FACTS = ["levels", "work_modes", "languages", "german_max", "salary"] as const;
const some = <T extends string>(values: readonly T[]) => z.array(z.enum(values as readonly [T, ...T[]])).min(1).optional();

/** The filters of the job list, any of them together; a search saved from it keeps them. */
export const jobFiltersShape = z.strictObject({
  text: z.string().trim().min(1).max(200).optional().describe("Words that all appear in the title, the company, the place or the text; the start of a word is enough."),
  sources: some(FOUND_IN),
  company: z.string().trim().min(1).max(200).optional(),
  place: z.string().trim().min(1).max(200).optional(),
  work_modes: some(WORK_MODES),
  kinds: some(JOB_TYPES),
  levels: some(LEVELS),
  posted_within_days: z.number().int().min(1).max(365).optional(),
  languages: some(LANGUAGES),
  german_max: z.enum(GERMAN_LEVELS).optional().describe("The most German the job may ask for."),
  salary: z.strictObject({ from: z.number().positive(), period: z.enum(PAY_PERIODS), currency: z.enum(CURRENCIES).default("EUR") }).optional().describe("The least it pays; a job stating another period or currency counts as not stated."),
  applied: z.boolean().optional(),
  include_unknown: z.array(z.enum(OPEN_FACTS)).optional().describe("Filters whose fact a job may leave unstated."),
});
export type JobFilters = z.output<typeof jobFiltersShape>;

/** A portal counts every query against its daily searches, so a search has few. */
export const MOST_QUERIES = 5;

/** A search saved the way a job portal keeps one: words to find, words to avoid, where, which kinds of job. */

export const savedSearchShape = z.strictObject({
  id: line,
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean().default(true),
  /** Whether Otium only lists the jobs it finds, or also applies to them. */
  mode: z.enum(["show", "show-and-apply"]).default("show"),
  /** What the sources are asked for, as typed into a portal's search field. */
  queries: z.array(z.string().trim().min(1).max(100)).max(MOST_QUERIES).default([]),
  /** Title words: a posting is kept when its title starts a word with one of them. */
  keywords: list,
  /** Whole words a title may not contain. */
  excluded: list,
  /** Places with the country they are in; empty with remote on means anywhere remote. */
  places: list,
  country: line,
  /** Whether remote roles open to the country count. */
  remote: z.boolean().default(false),
  /** Empty asks for any; a posting that states none is kept. */
  workplace: z.array(z.enum(WORKPLACES)).max(3).default([]),
  /** Empty asks for any kind. */
  jobTypes: z.array(z.enum(JOB_TYPES)).max(5).default([]),
  levels: z.array(z.enum(LEVELS)).max(5).default([]),
  /** Null uses the freshness setting. */
  postedWithinDays: z.number().int().min(1).max(365).nullable().default(null),
  /** How many of Autopilot's daily applications are kept for this search; null takes what the shares leave. */
  dailyShare: z.number().int().min(0).max(100).nullable().default(null),
  /** Only for a search saved from the job list: its jobs are the ones these filters leave, and nothing else above decides. It never applies. */
  filters: jobFiltersShape.optional(),
});
export type SavedSearch = z.output<typeof savedSearchShape>;

export const profileShape = z.strictObject({
  about: z
    // `photo` is the picture's path inside the user data directory.
    .strictObject({ name: line, email: line, phone: line, city: line, headline: line, linkedin: line, github: line, website: line, photo: line })
    .prefault({}),
  experience: z.array(experience).max(50).default([]),
  projects: z.array(project).max(100).default([]),
  research: z.array(research).max(50).default([]),
  education: z.array(education).max(30).default([]),
  skills: list,
  /** What discovery looks for, filters and scores by. */
  searches: z.array(savedSearchShape).max(20).default([]),
  languages: z.array(z.strictObject({ name: line, level: line })).max(30).default([]),
  certifications: z.array(credential).max(50).default([]),
  awards: z.array(credential).max(50).default([]),
  /** Where and when the user can work. */
  availability: z
    .strictObject({
      startDate: line,
      hoursPerWeek: line,
      /** Whether the user studies; only then does "studentUntil" mean anything. */
      enrolled: z.boolean().default(false),
      studentUntil: month,
      /** An enrolled user who can already take a full-time job, such as with only the thesis left. */
      fullTimeNow: z.boolean().default(false),
      places: list,
      willRelocate: z.boolean().default(false),
      workPermit: long,
      /** One sentence for a letter when a posting asks about work authorisation, in the language of the user's letters. */
      permitSummary: line,
      /** Places reachable for occasional office days (hybrid work). */
      occasionalPlaces: list,
      remote: z.enum(["any", "remote", "hybrid", "onsite"]).default("any"),
      /** Days between an application and the earliest start; empty until the user says. */
      noticeDays: days.nullable().default(null),
      /** From this day of the month the earliest start moves to the 1st of the next month. */
      monthEndCutoffDay: z.number().int().min(1).max(32).nullable().default(null),
      hoursSemester: hours.nullable().default(null),
      hoursBreaks: hours.nullable().default(null),
      /** Role types the user does not take, each with the reason the fit check gives. */
      excludedRoleTypes: z.record(z.string(), line).default({}),
      /** A work permit's limit on full days a year, when it has one. */
      permitFullDaysPerYear: z.number().int().min(0).max(366).nullable().default(null),
      mandatoryInternship: z.boolean().default(false),
    })
    .prefault({}),
  /** For application forms only: never shown to a model or put on a CV. */
  forms: z
    .strictObject({
      street: line,
      postalCode: line,
      city: line,
      country: line,
      nationality: line,
      salutation: line,
      salutationDe: line,
      dateOfBirth: line,
      salary: line,
      /** The salary to give for a role type (werkstudent, internship, full_time) a form names. */
      salaryByRole: z.record(z.string(), line).default({}),
    })
    .prefault({}),
});
export type Profile = z.output<typeof profileShape>;

const span = (start: string, end: string): string => (!start || start === end ? end : `${start} to ${end || "now"}`);
const filled = (parts: string[]): string => parts.filter(Boolean).join(", ");

function section(title: string, entries: string[]): string[] {
  const kept = entries.filter(Boolean);
  return kept.length ? [`## ${title}\n\n${kept.join("\n\n")}`] : [];
}

const entry = (heading: string, what: string, skills: string[]): string =>
  [`### ${heading}`, what, skills.length ? `Skills: ${skills.join(", ")}` : ""].filter(Boolean).join("\n");

/** What a model may know of the user: everything but the form details. */
export function profileText(p: Profile): string {
  const a = p.availability;
  return [
    `# ${filled([p.about.name, p.about.headline, p.about.city])}`,
    ...section("Experience", p.experience.map((e) => entry(filled([e.title, e.company, e.location, span(e.start, e.end)]), e.what, e.skills))),
    ...section("Projects", p.projects.map((e) => entry(filled([e.title, span(e.start, e.end)]), e.what, e.skills))),
    ...section("Research", p.research.map((r) => entry(filled([r.title, span(r.start, r.end)]), r.what, []))),
    ...section("Education", p.education.map((e) => entry(filled([e.degree, e.school, e.location, span(e.start, e.end), e.grade]), e.what, []))),
    ...section("Skills", [p.skills.join(", ")]),
    ...section("Languages", p.languages.map((l) => `- ${filled([l.name, l.level])}`)),
    ...section("Certifications", p.certifications.map((c) => `- ${filled([c.name, c.issuer, c.date])}`)),
    ...section("Awards", p.awards.map((a) => `- ${filled([a.name, a.issuer, a.date])}`)),
    ...section("Availability", [
      [
        a.startDate && `Can start: ${a.startDate}`,
        a.hoursPerWeek && `Hours a week: ${a.hoursPerWeek}`,
        a.fullTimeNow && "Can take a full-time job now.",
        a.studentUntil && `Student until: ${a.studentUntil}`,
        a.places.length > 0 && `Works in: ${a.places.join(", ")}`,
        `Willing to relocate: ${a.willRelocate ? "yes" : "no"}`,
        a.workPermit && `Work permit: ${a.workPermit}`,
      ]
        .filter(Boolean)
        .join("\n"),
    ]),
  ].join("\n\n");
}
