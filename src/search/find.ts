// Finding jobs in the list: the filters, any of them together, and what each one does to the
// result. One pass over the open jobs answers all of it, since a job that fails exactly one
// filter is what that filter took away. Reads only; owns no table.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { APPLIED_STATUSES, TRACKER_STATUSES } from "../core/statuses.ts";
import { ledgerJobs, ledgerMatcher } from "../core/ledger.ts";
import { DEFAULT_FRESHNESS_DAYS } from "../discovery/queries.ts";
import { mergeKey, normaliseCity, normaliseCompany, plain } from "../jobs/dedupe.ts";
import type { Posting, PostingSource } from "../jobs/posting.ts";
import { SITES } from "../pacing/config.ts";
import { CURRENCIES, GERMAN_LEVELS, LANGUAGES, PAY_PERIODS, WORK_MODES } from "../jobs/terms.ts";
import { FOUND_IN, jobFiltersShape, JOB_TYPES, LEVELS, OPEN_FACTS, type JobFilters, type SavedSearch } from "../profile/profile.ts";
import type { Salary } from "./facts.ts";
import type { Fit } from "./fits.ts";

export const findShape = jobFiltersShape.extend({
  search: z.string().optional().describe("The id of a saved search the job fits."),
  hidden: z.boolean().default(false).describe("Shows the hidden jobs instead."),
  page: z.number().int().min(1).default(1),
  size: z.number().int().min(1).max(100).default(50),
});
export type Find = z.output<typeof findShape>;

const FILTERS = ["text", "search", "sources", "company", "place", "work_modes", "kinds", "levels", "posted_within_days", "languages", "german_max", "salary", "applied"] as const;
type Filter = (typeof FILTERS)[number];
/** The filters whose choices are listed with what each would leave. */
const CHOICES = ["sources", "work_modes", "kinds", "levels", "languages"] as const;

export const cardShape = z.strictObject({
  id: z.string(),
  company: z.string(),
  title: z.string(),
  place: z.string(),
  kind: z.enum(JOB_TYPES),
  level: z.enum(LEVELS).nullable(),
  workMode: z.enum(WORK_MODES).nullable(),
  language: z.enum(LANGUAGES).nullable(),
  german: z.enum(GERMAN_LEVELS).nullable(),
  salary: z.strictObject({ from: z.number(), to: z.number().nullable(), period: z.enum(PAY_PERIODS), currency: z.enum(CURRENCIES) }).nullable(),
  postedAt: z.string().nullable(),
  firstSeen: z.string(),
  lastSeen: z.string(),
  /** `companyPage` is true only for a page of the company's own board: anyone can put a link in an advert. */
  links: z.array(z.strictObject({ source: z.enum(FOUND_IN), url: z.string(), companyPage: z.boolean() })),
  /** What the ledger has for this role. */
  application: z.strictObject({ id: z.string(), status: z.enum(TRACKER_STATUSES) }).nullable(),
  hidden: z.boolean(),
});
export type Card = z.infer<typeof cardShape>;

const counts = <T extends readonly string[]>(names: T) => z.strictObject(Object.fromEntries(names.map((n) => [n, z.number()])) as Record<T[number], z.ZodNumber>);

export const foundShape = z.strictObject({
  total: z.number(),
  jobs: z.array(cardShape),
  /** Jobs that pass every other filter but do not state this one's fact. */
  unknown: counts(OPEN_FACTS),
  /** Jobs each filter alone took away. */
  removed: counts(FILTERS),
  /** Each choice of a filter with the jobs it would leave. */
  options: z.strictObject(Object.fromEntries(CHOICES.map((c) => [c, z.array(z.strictObject({ value: z.string(), n: z.number() }))])) as Record<(typeof CHOICES)[number], z.ZodArray<z.ZodObject<{ value: z.ZodString; n: z.ZodNumber }>>>),
});

export const idOf = (number: number): string => `found-${number}`;
/** The number in a found job's id, or null when it is none. */
export const numberOf = (id: string): number | null => (/^found-\d+$/.test(id) ? Number(id.slice(6)) : null);

interface Row {
  number: number;
  company: string;
  title: string;
  place: string;
  city: string;
  kind: Card["kind"];
  level: Card["level"];
  work_mode: Card["workMode"];
  language: Card["language"];
  german: Card["german"];
  salary: string | null;
  posted_at: string | null;
  first_seen: string;
  last_seen: string;
  dated: string;
  hidden: number;
  fits: string | null;
}

const COLUMNS = "number, company, title, place, city, kind, level, work_mode, language, german, salary, posted_at, first_seen, last_seen, dated, hidden, fits";
const DAY_MS = 86_400_000;
export const daysAgo = (now: Date, days: number): string => new Date(now.getTime() - days * DAY_MS).toISOString();

/** What the filters read; every open job is loaded with these for each answer, so they are few. */
type Slim = Omit<Row, "posted_at" | "first_seen" | "last_seen" | "hidden">;
const SLIM = "number, company, title, place, city, kind, level, work_mode, language, german, salary, dated";

/** One filter's answer for a job: null when the posting does not state the fact. */
type Test = (r: Slim) => boolean | null;

/** The open jobs that pass every filter, newest first, with what each filter leaves out. */
export function findJobs(db: DatabaseSync, find: Find, places: { searches: SavedSearch[]; keepDays: number }, now: Date): z.infer<typeof foundShape> {
  const sources = sourcesOf(db);
  const fits = find.search === undefined ? "NULL" : "fits";
  const rows = db.prepare(`SELECT ${SLIM}, ${fits} AS fits FROM found_jobs WHERE closed = 0 AND hidden = ? AND last_seen >= ? ORDER BY dated DESC, number DESC`).all(find.hidden ? 1 : 0, daysAgo(now, places.keepDays)) as unknown as Slim[];
  const applications = applicationsOf(db);
  const tests = testsOf(db, find, places.searches, sources, applications, now);
  const lenient = new Set<Filter>(find.include_unknown ?? []);

  const kept: Slim[] = [];
  const unknown = Object.fromEntries(OPEN_FACTS.map((f) => [f, 0])) as Record<(typeof OPEN_FACTS)[number], number>;
  const removed = Object.fromEntries(FILTERS.map((f) => [f, 0])) as Record<Filter, number>;
  const options = Object.fromEntries(CHOICES.map((c) => [c, new Map<string, number>()])) as Record<(typeof CHOICES)[number], Map<string, number>>;
  for (const r of rows) {
    // No source has it any more.
    if (!sources.has(r.number)) continue;
    let failed: Filter | null = null;
    let open: Filter | null = null;
    let misses = 0;
    for (const [filter, passes] of tests) {
      const answer = passes(r);
      if (answer === true) continue;
      if (answer === null) open = filter;
      if (answer === null && lenient.has(filter)) continue;
      misses++;
      failed = filter;
      if (misses > 1) break;
    }
    if (misses > 1) continue;
    if (failed === null) kept.push(r);
    else if (failed !== open) removed[failed]++;
    if (open !== null && (failed === null || failed === open)) unknown[open as (typeof OPEN_FACTS)[number]]++;
    // A choice's count leaves its own filter out, so it says what picking it would give.
    for (const c of CHOICES) if (failed === null || failed === c) for (const v of valuesOf(r, c, sources)) options[c].set(v, (options[c].get(v) ?? 0) + 1);
  }
  const page = kept.slice((find.page - 1) * find.size, find.page * find.size);
  return {
    total: kept.length,
    jobs: page.map((r) => cardOf(db, rowOf(db, r.number)!, applications)),
    unknown,
    removed,
    options: Object.fromEntries(CHOICES.map((c) => [c, [...options[c]].map(([value, n]) => ({ value, n })).sort((a, b) => b.n - a.n || a.value.localeCompare(b.value))])) as z.infer<typeof foundShape>["options"],
  };
}

/** What the filters are answered with beside the job itself. */
type Places = [searches: SavedSearch[], sources: Map<number, string[]>, applications: (r: Slim) => Card["application"], now: Date];

function testsOf(db: DatabaseSync, find: JobFilters & { search?: string | undefined }, ...places: Places): [Filter, Test][] {
  const [, sources, applications, now] = places;
  const stated = <T>(value: T | null, passes: (v: T) => boolean): boolean | null => (value === null ? null : passes(value));
  const tests: [Filter, Test | false][] = [
    ["search", find.search !== undefined && inSearch(db, find.search, places)],
    ["kinds", find.kinds !== undefined && ((r) => find.kinds!.includes(r.kind))],
    ["posted_within_days", find.posted_within_days !== undefined && since(daysAgo(now, find.posted_within_days))],
    ["sources", find.sources !== undefined && ((r) => (sources.get(r.number) ?? []).some((s) => (find.sources as string[]).includes(s)))],
    ["company", find.company !== undefined && within(find.company, (r) => r.company)],
    ["place", find.place !== undefined && inPlace(find.place)],
    ["levels", find.levels !== undefined && ((r) => stated(r.level, (v) => find.levels!.includes(v)))],
    ["work_modes", find.work_modes !== undefined && ((r) => stated(r.work_mode, (v) => find.work_modes!.includes(v)))],
    ["languages", find.languages !== undefined && ((r) => stated(r.language, (v) => find.languages!.includes(v)))],
    ["german_max", find.german_max !== undefined && ((r) => stated(r.german, (v) => GERMAN_LEVELS.indexOf(v) <= GERMAN_LEVELS.indexOf(find.german_max!)))],
    ["salary", find.salary !== undefined && ((r) => pays(r, find.salary!))],
    ["text", find.text !== undefined && hasWords(db, find.text)],
    ["applied", find.applied !== undefined && ((r) => isApplied(applications(r)) === find.applied)],
  ];
  return tests.filter((t): t is [Filter, Test] => t[1] !== false);
}

const since = (from: string): Test => (r) => r.dated >= from;

/** The filter that takes a job from a search saved with filters, or null when it is one of its jobs. */
function takenBy(db: DatabaseSync, filters: JobFilters, places: Places): (r: Slim) => { filter: Filter; stated: boolean } | null {
  const tests = testsOf(db, filters, ...places);
  const lenient = new Set<Filter>(filters.include_unknown ?? []);
  return (r) => {
    for (const [filter, passes] of tests) {
      const answer = passes(r);
      if (answer === false || (answer === null && !lenient.has(filter))) return { filter, stated: answer !== null };
    }
    return null;
  };
}

function inSearch(db: DatabaseSync, id: string, places: Places): Test {
  const [searches, , , now] = places;
  const search = searches.find((s) => s.id === id);
  if (!search) return () => false;
  if (search.filters) {
    const taken = takenBy(db, search.filters, places);
    return (r) => taken(r) === null;
  }
  const from = daysAgo(now, search.postedWithinDays ?? DEFAULT_FRESHNESS_DAYS);
  return (r) => r.dated >= from && r.fits !== null && (JSON.parse(r.fits) as Fit[]).some((f) => f.search === id && f.reason === null);
}

function within(wanted: string, of: (r: Slim) => string): Test {
  const w = plain(wanted);
  return (r) => plain(of(r)).includes(w);
}

/** Any way of writing the city matches: "Munich" finds "München, Bayern". */
function inPlace(wanted: string): Test {
  const city = normaliseCity(wanted);
  const named = within(wanted, (r) => r.place);
  return (r) => r.city === city || named(r);
}

function pays(r: Slim, least: NonNullable<Find["salary"]>): boolean | null {
  if (r.salary === null) return null;
  const s = JSON.parse(r.salary) as Salary;
  return s.period === least.period && s.currency === least.currency ? (s.to ?? s.from) >= least.from : null;
}

function hasWords(db: DatabaseSync, text: string): Test {
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return () => false;
  const hits = db.prepare("SELECT rowid FROM found_text WHERE found_text MATCH ?").all(words.map((w) => `"${w}"*`).join(" ")) as { rowid: number }[];
  const found = new Set(hits.map((h) => h.rowid));
  return (r) => found.has(r.number);
}

const isApplied = (a: Card["application"]): boolean => a !== null && APPLIED_STATUSES.includes(a.status);

/** What the ledger has for a job. Only a job of a company the ledger knows is compared by title, which is slow. */
function applicationsOf(db: DatabaseSync): (r: Pick<Row, "number" | "company" | "title">) => Card["application"] {
  const first = (company: string): string => normaliseCompany(company).split(" ")[0] ?? "";
  const companies = new Set(ledgerJobs(db).flatMap((j) => [first(j.company), ...j.origins.map((o) => first(o.company))]));
  const matcher = ledgerMatcher(db);
  const known = new Map<number, Card["application"]>();
  return (r) => {
    if (!companies.has(first(r.company))) return null;
    if (!known.has(r.number)) {
      const job = matcher({ company: r.company, role: r.title, url: "" });
      known.set(r.number, job ? { id: job.id, status: job.status } : null);
    }
    return known.get(r.number)!;
  };
}

/** Where each job can be seen now; a job in none is off the list. */
export function sourcesOf(db: DatabaseSync): Map<number, string[]> {
  const found = new Map<number, string[]>();
  for (const { job, source } of db.prepare("SELECT job, source FROM found_links WHERE gone = 0").all() as { job: number; source: string }[]) {
    const all = found.get(job);
    if (!all) found.set(job, [source]);
    else if (!all.includes(source)) all.push(source);
  }
  return found;
}

const rowOf = (db: DatabaseSync, number: number): (Row & { closed: number }) | undefined => db.prepare(`SELECT ${COLUMNS}, closed FROM found_jobs WHERE number = ?`).get(number) as unknown as (Row & { closed: number }) | undefined;

function valuesOf(r: Slim, choice: (typeof CHOICES)[number], sources: Map<number, string[]>): string[] {
  if (choice === "sources") return sources.get(r.number) ?? [];
  const value = { kinds: r.kind, levels: r.level, work_modes: r.work_mode, languages: r.language }[choice];
  return value === null ? [] : [value];
}

function cardOf(db: DatabaseSync, r: Row, application: (r: Pick<Row, "number" | "company" | "title">) => Card["application"]): Card {
  return {
    id: idOf(r.number),
    company: r.company,
    title: r.title,
    place: r.place,
    kind: r.kind,
    level: r.level,
    workMode: r.work_mode,
    language: r.language,
    german: r.german,
    salary: r.salary === null ? null : (JSON.parse(r.salary) as Salary),
    postedAt: r.posted_at,
    firstSeen: r.first_seen,
    lastSeen: r.last_seen,
    links: linksOf(db, r.number),
    application: application(r),
    hidden: r.hidden === 1,
  };
}

/** Where a job can be seen now, the company's own pages first. */
function linksOf(db: DatabaseSync, number: number): Card["links"] {
  const rows = db.prepare("SELECT source, url, page_url, company_page FROM found_links WHERE job = ? AND gone = 0 ORDER BY seen_at DESC").all(number) as { source: Card["links"][number]["source"]; url: string; page_url: string | null; company_page: number }[];
  const links = rows.flatMap((l) => [{ source: l.source, url: l.url, companyPage: l.company_page === 1 }, ...(l.page_url ? [{ source: l.source, url: l.page_url, companyPage: false }] : [])]);
  const once = links.filter((l, i) => links.findIndex((x) => x.url === l.url) === i);
  return once.sort((a, b) => Number(b.companyPage) - Number(a.companyPage));
}

const PORTALS: readonly string[] = [...SITES, "bundesagentur"];

/** Where to apply: the company's own page, else a page off the portals, else what there is. */
export const linkToApply = (links: Card["links"]): Card["links"][number] | undefined => links.find((l) => l.companyPage) ?? links.find((l) => !PORTALS.includes(l.source)) ?? links[0];

/** The open jobs, hidden ones left out, that fit any of these searches and that the ledger does not have, each with the searches it fits. `content` changes with the posting. */
export function fittingJobs(db: DatabaseSync, searches: SavedSearch[], keepDays: number, now: Date): { number: number; content: string | null; searches: string[] }[] {
  const sources = sourcesOf(db);
  const applications = applicationsOf(db);
  const from = new Map(searches.map((s) => [s.id, daysAgo(now, s.postedWithinDays ?? DEFAULT_FRESHNESS_DAYS)]));
  const rows = db.prepare("SELECT number, company, title, dated, content, fits FROM found_jobs WHERE closed = 0 AND hidden = 0 AND fits IS NOT NULL AND last_seen >= ?").all(daysAgo(now, keepDays)) as { number: number; company: string; title: string; dated: string; content: string | null; fits: string }[];
  return rows.flatMap((r) => {
    if (!sources.has(r.number)) return [];
    const fits = (JSON.parse(r.fits) as Fit[]).filter((f) => f.reason === null && r.dated >= (from.get(f.search) ?? "~")).map((f) => f.search);
    return fits.length > 0 && applications(r) === null ? [{ number: r.number, content: r.content, searches: fits }] : [];
  });
}

/** An open job of the list as the posting to apply to; null when no source has it any more. */
export function foundPosting(db: DatabaseSync, number: number): Posting | null {
  const row = rowOf(db, number);
  const link = row && linkToApply(linksOf(db, number));
  if (!row || !link) return null;
  const { id, board } = db.prepare("SELECT id, board FROM found_links WHERE job = ? AND gone = 0 AND (url = ? OR page_url = ?)").get(number, link.url, link.url) as { id: string; board: string };
  const { body } = db.prepare("SELECT body FROM found_text WHERE rowid = ?").get(number) as { body: string };
  const posting = { id, source: link.source as PostingSource, sourceId: id, board, company: row.company, title: row.title, location: row.place, description: body, postedAt: row.posted_at, applyUrl: link.url, contentHash: "" };
  return { ...posting, firstSeen: row.first_seen, lastSeen: row.last_seen, mergeKey: mergeKey(posting), canonicalId: null, removedAt: null };
}

/** One job of the list, also one that left it, with its text and how it fits each saved search; null when there is none. */
export function foundJob(db: DatabaseSync, id: string, searches: SavedSearch[], now: Date): { job: Card; text: string; open: boolean; fits: Fit[] } | null {
  const number = numberOf(id);
  const row = number === null ? undefined : rowOf(db, number);
  if (!row) return null;
  const { body } = db.prepare("SELECT body FROM found_text WHERE rowid = ?").get(row.number) as { body: string };
  const applications = applicationsOf(db);
  const job = cardOf(db, row, applications);
  const places: Places = [searches, sourcesOf(db), applications, now];
  const filtered = searches.flatMap(({ id: search, enabled, filters }): Fit[] => {
    if (!enabled || !filters) return [];
    const taken = takenBy(db, filters, places)(row);
    return [{ search, reason: taken && `${taken.filter.replaceAll("_", " ")}: ${taken.stated ? "left out by this filter" : "the posting does not state it"}` }];
  });
  return { job, text: body, open: row.closed === 0 && job.links.length > 0, fits: [...(row.fits === null ? [] : (JSON.parse(row.fits) as Fit[])), ...filtered] };
}
