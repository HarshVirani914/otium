// The single posting shape every discovery adapter normalises into, plus the context
// adapters read with. Adapters own the parsing; this file owns only the shapes.

import type { NormalisedPosting, Posting, PostingSource } from "../jobs/posting.ts";
import type { Fetched, HostLimiter } from "./limiter.ts";
import { sha256Hex } from "../util/hash.ts";

/** How a posting compares with what the store held before this read. */
export type Change = "new" | "changed" | "unchanged";

/** What an adapter read from one board. */
export interface BoardResult {
  board: string;
  postings: NormalisedPosting[];
  /** Entries the board returned that could not be normalised, with the reason. */
  rejected: { entry: string; reason: string }[];
  /** Set when the board could not be read completely; postings read before it are kept. */
  error: string | null;
}

/** API base URLs per source; tests point them at fixture servers. */
export interface SourceApis {
  greenhouse: string;
  lever: { us: string; eu: string };
  ashby: string;
  smartrecruiters: string;
  /** Replaces the tenant's own origin (https://{company}.wdN.myworkdayjobs.com) when set. */
  workday: string | null;
  /**
   * Personio, Recruitee, softgarden and d.vinci give every account a host of its own:
   * the base URL is a template whose `{board}` is replaced by the account name.
   */
  personio: string;
  recruitee: string;
  softgarden: string;
  dvinci: string;
  join: string;
  workable: string;
  /** The Jobsuche service base, without a version. */
  bundesagentur: string;
}

/** A posting read before, as far as reusing its detail needs it. */
export type StoredPosting = NormalisedPosting & Pick<Posting, "removedAt">;

export interface AdapterContext {
  /** Every request of every adapter goes through it. */
  limiter: HostLimiter;
  apis: SourceApis;
  now: Date;
  /** The stored posting with this id, if any, for reusing its detail. */
  stored: (id: string) => StoredPosting | undefined;
  /** How long a stored detail is reused before it is read again; 0 reads every time. */
  detailMaxAgeDays: number;
  /**
   * Only check that the board answers (registry validation): adapters that read a
   * detail per posting (SmartRecruiters, Workday) stop after the first listing page
   * and return no postings.
   */
  probe?: boolean;
  /** For sources that are searches rather than boards (Bundesagentur). */
  search: {
    /** Whether a title passes the search titles and exclusions, so its detail is worth a request. */
    relevant: (title: string) => boolean;
    /** Only postings published within this many days are asked for. */
    publishedWithinDays: number;
    /** Result pages read per search at most. */
    maxPages: number;
  };
}

/**
 * The base URL of an account that has a host of its own, from the source's template,
 * or null when the board cannot be a host label (and so cannot be an account name).
 */
export function accountBase(template: string, board: string): string | null {
  const account = board.trim().toLowerCase();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(account) ? template.replace("{board}", account) : null;
}

/** The board error for a failed board request: a 404 means the board does not exist. */
export function boardError(failed: Extract<Fetched, { ok: false }>): string {
  return failed.status === 404 ? "board not found (HTTP 404)" : failed.error;
}

/** Builds the normalised posting: stable id and content hash from the fields. */
export function normalised(
  source: PostingSource,
  sourceId: string,
  board: string,
  fields: Pick<NormalisedPosting, "company" | "title" | "location" | "description">,
  postedAt: string | null,
  applyUrl: string,
): NormalisedPosting {
  return { id: stableId(source, sourceId), source, sourceId, board, ...fields, postedAt, applyUrl, contentHash: contentHash(fields) };
}

/** A stable posting id from the source and the source's own id. */
export function stableId(source: PostingSource, sourceId: string): string {
  return `job-${sha256Hex(`${source}:${sourceId}`).slice(0, 20)}`;
}

/** Hashes the fields that matter to the user, so a changed posting is detected. */
export function contentHash(p: Pick<NormalisedPosting, "company" | "title" | "location" | "description">): string {
  return sha256Hex([p.company, p.title, p.location, p.description].map((s) => s.trim()).join("\u0000"));
}

