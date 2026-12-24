// Whether each source is read, how its reads have gone and when it is due again: the user's switch,
// what the last read gave, the wait after failures and what ends the reading of it. Owns the
// core_sources table. Which sources there are comes from src/search/sources.ts, not from here.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { SOURCES } from "../jobs/posting.ts";
import { SITES, type Site } from "../pacing/config.ts";
import { appendEvent } from "./events.ts";
import type { Change } from "./change.ts";
import { sourceKey } from "./sources/list.ts";
import type { Source } from "./sources/source.ts";
import { isBoardNotFound } from "../discovery/registry.ts";
import type { SearchConfig } from "../discovery/search.ts";
import type { Configured } from "../search/sources.ts";

/** A portal of which this many reads in a row failed is left alone until the user switches it on. */
const BLOCKS_TO_PAUSE = 3;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The wait after a first failure, doubled by each further one up to a day: short, since the Mac may only have been offline. */
const FIRST_WAIT_MS = HOUR_MS / 2;

export const sourceStateShape = z.strictObject({
  /** The name set_source takes. */
  key: z.string(),
  system: z.enum([...SOURCES, ...SITES]),
  board: z.string(),
  kind: z.enum(["portal", "company_board", "agency_search"]),
  state: z.enum(["on", "off", "paused"]),
  /** Why it is paused. */
  why: z.string().nullable(),
  lastReadAt: z.string().nullable(),
  /** How many postings the last read gave. */
  postings: z.number().nullable(),
  /** Reads in a row that failed. */
  failures: z.number(),
  /** What went wrong in the last read. */
  error: z.string().nullable(),
  /** When it is read next by itself; null when it is not. */
  nextReadAt: z.string().nullable(),
  /** The job and saved search that added this company; null when the user or the settings did. */
  foundBy: z.string().nullable(),
  /** Whether remove_board can take it out. */
  removable: z.boolean(),
});
export type SourceState = z.infer<typeof sourceStateShape>;

type Row = { off: number; paused: string | null; failures: number; last_read_at: string | null; postings: number | null; error: string | null; asked: number; missing_days: number; missing_on: string | null };

const NEVER: Row = { off: 0, paused: null, failures: 0, last_read_at: null, postings: null, error: null, asked: 0, missing_days: 0, missing_on: null };

const rowOf = (db: DatabaseSync, key: string): Row => (db.prepare("SELECT * FROM core_sources WHERE key = ?").get(key) as Row | undefined) ?? NEVER;

const stateOf = (row: Row): SourceState["state"] => (row.off ? "off" : row.paused === null ? "on" : "paused");

function save(db: DatabaseSync, key: string, r: Row): void {
  db.prepare("INSERT OR REPLACE INTO core_sources (key, off, paused, failures, last_read_at, postings, error, asked, missing_days, missing_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    key, r.off, r.paused, r.failures, r.last_read_at, r.postings, r.error, r.asked, r.missing_days, r.missing_on,
  );
}

/** A source as the list of sources names it, whatever reads it. */
export type SourceEntry = Pick<SourceState, "key" | "system" | "board" | "kind">;

export const entryOf = (source: Source): SourceEntry => ({
  key: sourceKey(source),
  system: source.system,
  board: source.board,
  kind: source.system === "bundesagentur" ? "agency_search" : "company_board",
});

export const portalEntry = (site: Site): SourceEntry => ({ key: site, system: site, board: site, kind: "portal" });

/** What a source's state is read with, besides its own row. */
type Around = Pick<Configured, "stops" | "removable" | "foundBy"> & { search: Pick<SearchConfig, "reading"> };

/** The state of one source, as the list of sources shows it. */
export function sourceState(db: DatabaseSync, source: SourceEntry, around: Around): SourceState {
  const row = rowOf(db, source.key);
  const stopped = around.stops.get(source.system as Site);
  const held = stopped !== undefined && !row.off;
  const state = held ? "paused" : stateOf(row);
  return {
    ...source,
    state,
    why: held ? stopped.why : row.paused,
    lastReadAt: row.last_read_at,
    postings: row.postings,
    failures: row.failures,
    error: row.error,
    nextReadAt: state !== "on" ? null : dueAt(db, source.key, source.system, around.search.reading),
    foundBy: around.foundBy.get(source.key) ?? null,
    removable: around.removable.has(source.key),
  };
}

/** When Search reads a source again by itself; the earliest time there is when it was never read, null while Search does not read by itself. */
export function dueAt(db: DatabaseSync, key: string, system: SourceEntry["system"], reading: SearchConfig["reading"]): string | null {
  if (!reading.on) return null;
  const row = rowOf(db, key);
  if (row.last_read_at === null) return new Date(0).toISOString();
  const portal = (SITES as readonly string[]).includes(system);
  const usual = (portal ? reading.portalHours : system === "bundesagentur" ? reading.agencyHours : reading.boardHours) * HOUR_MS;
  const wait = row.failures === 0 ? usual : row.missing_on !== null ? DAY_MS : Math.min(DAY_MS, FIRST_WAIT_MS * 2 ** (row.failures - 1));
  return new Date(Date.parse(row.last_read_at) + wait).toISOString();
}

/** Asks for a read of these sources at once, whenever they are due. */
export function askFor(db: DatabaseSync, keys: string[]): void {
  for (const key of keys) save(db, key, { ...rowOf(db, key), asked: 1 });
}

/** The sources a read was asked for and that were not read since. */
export const askedFor = (db: DatabaseSync): Set<string> => new Set((db.prepare("SELECT key FROM core_sources WHERE asked = 1").all() as { key: string }[]).map((r) => r.key));

/** Forgets that a read of these was asked for. */
export function forgetAsked(db: DatabaseSync, keys: Iterable<string>): void {
  for (const key of keys) db.prepare("UPDATE core_sources SET asked = 0 WHERE key = ?").run(key);
}

/** Whether the source is read at all: not when the user switched it off or its failures paused it. */
export const isRead = (db: DatabaseSync, key: string): boolean => stateOf(rowOf(db, key)) === "on";

/** Forgets a source's switch and health, for one that is no longer listed. */
export const forgetSource = (db: DatabaseSync, key: string): void => void db.prepare("DELETE FROM core_sources WHERE key = ?").run(key);

/**
 * Records what a read gave. A read that gave postings is no failure, even with an error. A board
 * not found on `giveUpAfter` separate days in a row, and a portal of which three reads in a
 * row failed, are paused; anything else that fails is only read later.
 */
export function recordRead(c: Change, key: string, postings: number, error: string | null, giveUpAfter: number): void {
  const row = rowOf(c.db, key);
  const failures = error !== null && postings === 0 ? row.failures + 1 : 0;
  const missing = failures > 0 && isBoardNotFound(error);
  const day = c.at.slice(0, 10);
  const missingDays = missing ? row.missing_days + (row.missing_on === day ? 0 : 1) : 0;
  const why =
    missingDays >= giveUpAfter ? `not found on ${missingDays} separate days: ${error}` : (SITES as readonly string[]).includes(key) && failures >= BLOCKS_TO_PAUSE ? `failed ${failures} reads in a row: ${error}` : null;
  const pause = why !== null && row.paused === null;
  save(c.db, key, { off: row.off, paused: row.paused ?? why, failures, last_read_at: c.at, postings, error, asked: 0, missing_days: missingDays, missing_on: missing ? day : null });
  if (pause) appendEvent(c.db, { subject: { kind: "source", id: key }, kind: "source_paused", who: c.who, reason: why, change: { from: "on", to: "paused" }, at: c.at });
}

/** Switches a source on or off; switching it on also ends a pause and forgets its failures. */
export function switchSource(c: Change, key: string, on: boolean): void {
  const row = rowOf(c.db, key);
  const next: Row = on ? { ...row, off: 0, paused: null, failures: 0, missing_days: 0, missing_on: null } : { ...row, off: 1 };
  save(c.db, key, next);
  appendEvent(c.db, { subject: { kind: "source", id: key }, kind: "source_switched", who: c.who, reason: c.reason, change: { from: stateOf(row), to: stateOf(next) }, at: c.at });
}
