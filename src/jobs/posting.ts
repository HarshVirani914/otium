// The one shape of a posting that every module reads. Search makes it; owns the shape only.

import type { Site } from "../pacing/config.ts";

export const SOURCES = [
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "workday",
  "personio",
  "recruitee",
  "join",
  "workable",
  "softgarden",
  "dvinci",
  "bundesagentur",
] as const;
export type Source = (typeof SOURCES)[number];

/** Where a posting was found: a source an adapter reads, or a job board the browser reads. */
export type PostingSource = Source | Site;

/** A posting as an adapter returns it, before the store adds first seen and last seen. */
export interface NormalisedPosting {
  /** Stable id: a hash of the source and the source's own posting id. */
  id: string;
  source: PostingSource;
  /** The source's own id for the posting (Greenhouse: the job id). */
  sourceId: string;
  /** The board or feed the posting was read from (Greenhouse: the board token). */
  board: string;
  company: string;
  title: string;
  location: string;
  /** Plain text, tags stripped. */
  description: string;
  /** ISO timestamp, or null when the source gives none. */
  postedAt: string | null;
  applyUrl: string;
  /** Hash of the fields that matter to the user, so a changed posting can be detected. */
  contentHash: string;
  /**
   * When the description was read from a per-posting detail request (SmartRecruiters,
   * Workday), so a later read can reuse it; absent when there was no detail.
   */
  detailReadAt?: string;
}

/** A stored posting: the normalised posting plus when discovery first and last saw it. */
export interface Posting extends NormalisedPosting {
  firstSeen: string;
  lastSeen: string;
  /** Normalised company, title and city; postings sharing it are one job. */
  mergeKey: string;
  /** The posting whose job this one merged into, or null when it is its own job. */
  canonicalId: string | null;
  /** When discovery found the posting gone from its board, or null while it is listed. */
  removedAt: string | null;
}
