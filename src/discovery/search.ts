// Reads the search settings and the profile's saved searches: what discovery searches for and how
// it scores. The settings hold how discovery reads (sources, limits, weights); the saved searches
// hold what it looks for. An unreadable document or a profile with no enabled search stops the tool
// with an error naming the problem.

import { searchBoard } from "./bundesagentur.ts";
import { namesOf, remoteRegionsOf } from "../jobs/countries.ts";
import { DEFAULT_FRESHNESS_DAYS, queriesOf, type Query } from "./queries.ts";
import type { Site } from "../pacing/config.ts";
import type { Profile, SavedSearch } from "../profile/profile.ts";
import { searchDocument, SettingsDocumentError, type SearchDocument } from "../settings/documents.ts";
import { DEFAULT_LIMITS, type HostLimits } from "../settings/host-limits.ts";
import { readDocument, type SettingsReader } from "../settings/source.ts";
import { errorMessage } from "../util/error.ts";
import type { GermanLevel } from "../jobs/terms.ts";

export interface SearchConfig {
  /** The enabled saved searches; empty only for a reader that needs no search (limits, weights). */
  saved: SavedSearch[];
  /** Every place and country name the saved searches look in. */
  insidePlaces: string[];
  /** Regions a remote role may name for the countries of the saved searches. */
  remoteOpenTo: string[];
  /** The widest window of the saved searches, in days. */
  freshnessDays: number;
  germanMaxLevel: GermanLevel;
  sources: SearchDocument["sources"];
  /** What every source that takes a search is asked for. */
  queries: Query[];
  /** Whether Search reads by itself, how long after a read a source is due again, and the most boards the company list grows by. */
  reading: { on: boolean; agencyHours: number; boardHours: number; portalHours: number; mostFound: number };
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
  weights: SearchDocument["scoring"]["weights"];
  roleTypeScores: SearchDocument["scoring"]["role_type"];
  alsoCovered: string[];
  knownTerms: string[];
  angleFullAt: number;
  angleKeywords: Record<string, string[]>;
  titleSimilarity: number;
  /** Per-host limits for every adapter's requests (rate_limit, each field defaulted). */
  limits: HostLimits;
  /** Boards on different hosts read at once; boards sharing a host are read in turn. */
  parallelBoards: number;
  /** How long a SmartRecruiters or Workday detail is reused before it is read again. */
  detailMaxAgeDays: number;
  /** Separate days a registry board must be not found in a row before it is pruned. */
  pruneAfter: number;
}

/**
 * Reads the search settings (or a search.yml at a path) and, with a profile, its saved searches;
 * throws SettingsDocumentError naming the problem when unreadable, invalid or the profile has no enabled search.
 */
export function loadSearch(source: SettingsReader, profile?: Profile): SearchConfig {
  let read: { doc: unknown; where: string };
  try {
    read = readDocument(source, "search", "search config");
  } catch (error) {
    throw new SettingsDocumentError(`Cannot read the search config ${String(source)}: ${errorMessage(error)}`);
  }
  return parseSearch(read.doc, read.where, profile);
}

/** Validates a search document as loadSearch does; throws SettingsDocumentError naming `where` and every problem. */
export function parseSearch(doc: unknown, where: string, profile?: Profile): SearchConfig {
  const s = searchDocument(doc, where);
  const saved = profile ? profile.searches.filter((search) => search.enabled) : [];
  if (profile && saved.length === 0) throw new SettingsDocumentError("The profile has no enabled saved search. Add one under Jobs, Saved searches: what to look for, where, and which kinds of job.");
  const queries = queriesOf(saved);
  return {
    saved,
    queries,
    reading: { on: s.reading.on, agencyHours: s.reading.agency_hours, boardHours: s.reading.board_hours, portalHours: s.reading.portal_hours, mostFound: s.reading.most_found },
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
  };
}

function agencyBoards(queries: Query[], radiusKm: number | null): string[] {
  // "@" and "+" separate the parts of a search written as its board.
  const plain = (text: string): string => text.replace(/[@+]+/g, " ").replace(/\s+/g, " ").trim();
  const german = queries.filter((q) => namesOf(q.country).includes("Germany"));
  return [...new Set(german.map((q) => searchBoard(plain(q.query), q.countryWide ? null : plain(q.location), radiusKm)))];
}
