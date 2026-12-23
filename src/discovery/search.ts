// Reads the search settings and the profile's saved searches: what discovery searches for and how
// it scores. The settings hold how discovery reads (sources, limits, weights); the saved searches
// hold what it looks for. An unreadable document or a profile with no enabled search stops the tool
// with an error naming the problem.

import { z } from "zod";

import { searchBoard } from "./bundesagentur.ts";
import { namesOf, remoteRegionsOf } from "../jobs/countries.ts";
import { SOURCES } from "../jobs/posting.ts";
import { DEFAULT_FRESHNESS_DAYS, queriesOf, type Query } from "./queries.ts";
import { SITES, type Site } from "../pacing/config.ts";
import type { Profile, SavedSearch } from "../profile/profile.ts";
import { DEFAULT_LIMITS, type HostLimits } from "../settings/host-limits.ts";
import { readDocument, type SettingsReader } from "../settings/source.ts";
import { errorMessage } from "../util/error.ts";
import { GERMAN_LEVELS, type GermanLevel } from "../jobs/terms.ts";

const unit = z.number().min(0).max(1);
const terms = z.array(z.string().min(1));

/** The kinds of source a batch is divided between. */
export const SHARE_KINDS = ["portals", "agency", "company_boards"] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

const percent = z.number().int().min(0).max(100);
const most = z.number().int().min(1).optional();

const schema = z.object({
  shares: z.object({ portals: percent.default(70), agency: percent.default(20), company_boards: percent.default(10) }).prefault({}),
  budgets: z.object({ portals: most, agency: most, company_boards: most }).optional(),
  german: z.object({ max_level: z.enum(GERMAN_LEVELS) }),
  sources: z.array(z.object({ system: z.enum(SOURCES), board: z.string().min(1), company: z.string().min(1).optional() })),
  bundesagentur: z
    .object({
      on: z.boolean().default(true),
      radius_km: z.number().int().min(0).max(200).optional(),
      max_pages: z.number().int().min(1).default(2),
    })
    .prefault({}),
  reading: z
    .object({
      on: z.boolean().default(true),
      agency_hours: z.number().int().min(1).default(2),
      board_hours: z.number().int().min(1).default(24),
      most_found: z.number().int().min(0).default(200),
    })
    .prefault({}),
  list: z.object({ keep_days: z.number().int().min(1).default(15) }).prefault({}),
  job_boards: z.object({ sites: z.array(z.enum(SITES)).default([]) }).prefault({}),
  dealbreakers: z
    .object({
      work_permit: z.boolean().default(true),
      location: z.boolean().default(true),
      german: z.boolean().default(true),
      max_hours: z.number().int().min(1).optional(),
    })
    .prefault({}),
  match: z
    .object({ apply_from: percent.default(80), ask_from: percent.default(60), gap_tolerance: z.number().int().min(0).default(2) })
    .prefault({})
    .refine((m) => m.ask_from <= m.apply_from, { message: "must not be above apply_from", path: ["ask_from"] }),
  scoring: z.object({
    weights: z
      .object({ must_haves: unit, role_type: unit, freshness: unit, angle: unit })
      .refine((w) => Math.abs(w.must_haves + w.role_type + w.freshness + w.angle - 1) < 1e-6, "must sum to 1"),
    // A role of a kind a saved search asks for scores `match`, any other `other`.
    role_type: z.object({ match: unit.default(1), other: unit.default(0.6) }).prefault({}),
    must_haves: z.object({ also_covered: terms, known_terms: terms }),
    angles: z.object({ full_at: z.number().positive(), keywords: z.record(z.string(), terms) }),
  }),
  dedupe: z.object({ title_similarity: unit }),
  registry: z
    .object({
      prune_after: z.number().int().min(1).default(3),
      validate_limit: z.number().int().min(1).default(50),
    })
    .optional(),
  batch_size: z.number().int().min(1),
  early_select_score: unit.optional(),
  route_board_jobs: z.boolean().default(false),
  discovery_budget_minutes: z.number().positive().default(75),
  rate_limit: z
    .object({
      concurrency: z.number().int().min(1),
      requests_per_second: z.number().positive(),
      max_attempts: z.number().int().min(1),
      base_delay_ms: z.number().int().min(0),
      max_delay_ms: z.number().int().min(0),
      timeout_ms: z.number().int().min(1),
      parallel_boards: z.number().int().min(1),
      details_max_age_days: z.number().min(0),
    })
    .partial()
    .optional(),
});

type Raw = z.infer<typeof schema>;

export interface SearchConfig {
  /** The enabled saved searches; empty only for a reader that needs no search (shares, limits). */
  saved: SavedSearch[];
  /** Every place and country name the saved searches look in. */
  insidePlaces: string[];
  /** Regions a remote role may name for the countries of the saved searches. */
  remoteOpenTo: string[];
  /** The widest window of the saved searches, in days. */
  freshnessDays: number;
  germanMaxLevel: GermanLevel;
  sources: Raw["sources"];
  /** What every source that takes a search is asked for. */
  queries: Query[];
  /** Whether Search reads by itself, how long after a read a source is due again, and the most boards the company list grows by. */
  reading: { on: boolean; agencyHours: number; boardHours: number; mostFound: number };
  /** How long a job stays in the job list after a source last had it. */
  keepDays: number;
  /** The job portals an agent reads in the logged-in browser. */
  portals: Site[];
  /** The queries for Germany written as Bundesagentur boards; none while it is switched off. */
  bundesagenturSearches: string[];
  /** Result pages read per Bundesagentur search at most. */
  bundesagenturMaxPages: number;
  /** Which of the user's conditions reject a job; maxHours null leaves weekly hours open. */
  dealbreakers: { workPermit: boolean; location: boolean; german: boolean; maxHours: number | null };
  /** The match percentages from which a job is applied to or asked about, and the must-haves it may miss. */
  match: { applyFrom: number; askFrom: number; gapTolerance: number };
  weights: Raw["scoring"]["weights"];
  roleTypeScores: Raw["scoring"]["role_type"];
  alsoCovered: string[];
  knownTerms: string[];
  angleFullAt: number;
  angleKeywords: Record<string, string[]>;
  titleSimilarity: number;
  batchSize: number;
  /** The share of the batch each kind of source fills first. */
  shares: Record<ShareKind, number>;
  /** The most fresh postings a run takes from each kind; null is no limit. */
  budgets: Record<ShareKind, number | null>;
  /**
   * Running selection: a job scoring at least this is selected as soon as it is scored,
   * while discovery is still reading, until batch_size jobs are selected. null (the
   * default) selects only at the end of discovery.
   */
  earlySelectScore: number | null;
  /**
   * Selection follows each top job found on a job board to its application form before it
   * is selected, so only jobs that can be applied to are tailored. Off by default.
   */
  routeBoardJobs: boolean;
  /** Wall-clock minutes a discovery read may take; sources not read by then carry over to the next run. */
  discoveryBudgetMinutes: number;
  /** Per-host limits for every adapter's requests (rate_limit, each field defaulted). */
  limits: HostLimits;
  /** Boards on different hosts read at once; boards sharing a host are read in turn. */
  parallelBoards: number;
  /** How long a SmartRecruiters or Workday detail is reused before it is read again. */
  detailMaxAgeDays: number;
  /** Separate days a registry board must be not found in a row before it is pruned. */
  pruneAfter: number;
  /** Read from an older search.yml; nothing uses it. */
  validateLimit: number;
}

export class SearchConfigError extends Error {}

/**
 * Reads the search settings (or a search.yml at a path) and, with a profile, its saved searches;
 * throws SearchConfigError naming the problem when unreadable, invalid or the profile has no enabled search.
 */
export function loadSearch(source: SettingsReader, profile?: Profile): SearchConfig {
  let read: { doc: unknown; where: string };
  try {
    read = readDocument(source, "search", "search config");
  } catch (error) {
    throw new SearchConfigError(`Cannot read the search config ${String(source)}: ${errorMessage(error)}`);
  }
  return parseSearch(read.doc, read.where, profile);
}

/** Validates a search document as loadSearch does; throws SearchConfigError naming `where` and every problem. */
export function parseSearch(doc: unknown, where: string, profile?: Profile): SearchConfig {
  const parsed = schema.safeParse(doc);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new SearchConfigError(`The ${where} is invalid: ${issues}`);
  }
  const s = parsed.data;
  const saved = profile ? profile.searches.filter((search) => search.enabled) : [];
  if (profile && saved.length === 0) throw new SearchConfigError("The profile has no enabled saved search. Add one on the Profile page: what to look for, where, and which kinds of job.");
  const queries = queriesOf(saved);
  return {
    saved,
    queries,
    reading: { on: s.reading.on, agencyHours: s.reading.agency_hours, boardHours: s.reading.board_hours, mostFound: s.reading.most_found },
    keepDays: s.list.keep_days,
    portals: [...new Set(s.job_boards.sites)],
    insidePlaces: [...new Set(saved.flatMap((x) => [...x.places, ...namesOf(x.country)]))],
    remoteOpenTo: [...new Set(saved.flatMap((x) => (x.remote ? remoteRegionsOf(x.country) : [])))],
    freshnessDays: saved.length > 0 ? Math.max(...saved.map((x) => x.postedWithinDays ?? DEFAULT_FRESHNESS_DAYS)) : DEFAULT_FRESHNESS_DAYS,
    germanMaxLevel: s.german.max_level,
    sources: s.sources,
    bundesagenturSearches: s.bundesagentur.on ? agencyBoards(queries, s.bundesagentur.radius_km ?? null) : [],
    bundesagenturMaxPages: s.bundesagentur.max_pages,
    dealbreakers: { workPermit: s.dealbreakers.work_permit, location: s.dealbreakers.location, german: s.dealbreakers.german, maxHours: s.dealbreakers.max_hours ?? null },
    match: { applyFrom: s.match.apply_from, askFrom: s.match.ask_from, gapTolerance: s.match.gap_tolerance },
    weights: s.scoring.weights,
    roleTypeScores: s.scoring.role_type,
    alsoCovered: s.scoring.must_haves.also_covered,
    knownTerms: s.scoring.must_haves.known_terms,
    angleFullAt: s.scoring.angles.full_at,
    angleKeywords: s.scoring.angles.keywords,
    titleSimilarity: s.dedupe.title_similarity,
    batchSize: s.batch_size,
    shares: s.shares,
    budgets: { portals: s.budgets?.portals ?? null, agency: s.budgets?.agency ?? null, company_boards: s.budgets?.company_boards ?? null },
    earlySelectScore: s.early_select_score ?? null,
    routeBoardJobs: s.route_board_jobs,
    discoveryBudgetMinutes: s.discovery_budget_minutes,
    limits: {
      concurrency: s.rate_limit?.concurrency ?? DEFAULT_LIMITS.concurrency,
      requestsPerSecond: s.rate_limit?.requests_per_second ?? DEFAULT_LIMITS.requestsPerSecond,
      maxAttempts: s.rate_limit?.max_attempts ?? DEFAULT_LIMITS.maxAttempts,
      baseDelayMs: s.rate_limit?.base_delay_ms ?? DEFAULT_LIMITS.baseDelayMs,
      maxDelayMs: s.rate_limit?.max_delay_ms ?? DEFAULT_LIMITS.maxDelayMs,
      timeoutMs: s.rate_limit?.timeout_ms ?? DEFAULT_LIMITS.timeoutMs,
    },
    parallelBoards: s.rate_limit?.parallel_boards ?? 4,
    detailMaxAgeDays: s.rate_limit?.details_max_age_days ?? 7,
    pruneAfter: s.registry?.prune_after ?? 3,
    validateLimit: s.registry?.validate_limit ?? 50,
  };
}

function agencyBoards(queries: Query[], radiusKm: number | null): string[] {
  // "@" and "+" separate the parts of a search written as its board.
  const plain = (text: string): string => text.replace(/[@+]+/g, " ").replace(/\s+/g, " ").trim();
  const german = queries.filter((q) => namesOf(q.country).includes("Germany"));
  return [...new Set(german.map((q) => searchBoard(plain(q.query), q.countryWide ? null : plain(q.location), radiusKm)))];
}
