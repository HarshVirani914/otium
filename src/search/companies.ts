// The company list Search grows by itself: an employer whose job fits a saved search has its own
// board read from then on. The board is the one the job links to, or the one the company lists that
// ship with Otium give for the employer's name. Owns the table of these boards, their limit and that
// one the user removed stays away; the boards the user names are settings.

import type { DatabaseSync } from "node:sqlite";

import { sourceKey } from "../core/sources/list.ts";
import { boardFromUrl, loadSeeds, type BoardRef, type BoardSystem } from "../discovery/registry.ts";
import { normaliseCompany } from "../jobs/dedupe.ts";
import type { SavedSearch } from "../profile/profile.ts";
import type { Fit } from "./fits.ts";

export type FoundBoard = BoardRef & {
  /** The job and the saved search that brought it in. */
  why: string;
};

/** The boards the list grew by, in the order they were found. */
export const foundBoards = (db: DatabaseSync): FoundBoard[] =>
  (db.prepare("SELECT system, board, company, why FROM found_boards WHERE removed = 0 ORDER BY added_at, key").all() as { system: BoardSystem; board: string; company: string; why: string }[]).map((r) => ({ ...r }));

/** Takes a board off the list for good; false when it is not on it. */
export const removeFound = (db: DatabaseSync, key: string): boolean => db.prepare("UPDATE found_boards SET removed = 1 WHERE key = ? AND removed = 0").run(key).changes > 0;

/** Gives the boards of these employers, by name; empty for one the lists do not have. */
export type LookUp = (companies: string[]) => Map<string, BoardRef[]>;

/**
 * Looks employers up in the seed lists of `dir`. What was asked is remembered and the lists, tens of
 * thousands of names, are not: they are read again only when an employer is new.
 */
export function lookUpIn(dir: string): LookUp {
  const known = new Map<string, BoardRef[]>();
  return (companies) => {
    const asked = new Map<string, BoardRef[]>(companies.filter((c) => !known.has(c)).map((c) => [normaliseCompany(c), []]));
    asked.delete("");
    if (asked.size > 0) for (const list of loadSeeds(dir)) for (const entry of list.entries) if (entry.company) asked.get(normaliseCompany(entry.company))?.push(entry);
    for (const c of companies) if (!known.has(c)) known.set(c, asked.get(normaliseCompany(c)) ?? []);
    return known;
  };
}

/**
 * Adds the boards of the employers whose jobs, from the agency or a portal, fit one of `searches`,
 * unless the board is in `known`, until the list holds `most`. The jobs must be matched.
 */
export function growCompanies(db: DatabaseSync, searches: SavedSearch[], known: ReadonlySet<string>, most: number, lookUp: LookUp, at: string): void {
  let room = most - foundBoards(db).length;
  if (room <= 0) return;
  const names = new Map(searches.map((s) => [s.id, s.name]));
  const jobs = db
    .prepare("SELECT j.title, j.company, j.fits, l.url FROM found_jobs j JOIN found_links l ON l.job = j.number WHERE l.company_page = 0 AND l.gone = 0 AND j.closed = 0 AND j.fits IS NOT NULL ORDER BY j.number")
    .all() as { title: string; company: string; fits: string; url: string }[];
  const fitting = jobs.flatMap((job) => {
    const fit = (JSON.parse(job.fits) as Fit[]).find((f) => f.reason === null && names.has(f.search));
    return fit ? [{ ...job, search: names.get(fit.search) }] : [];
  });
  const byName = lookUp([...new Set(fitting.map((job) => job.company))]);
  const add = db.prepare("INSERT OR IGNORE INTO found_boards (key, system, board, company, why, added_at, removed) VALUES (?, ?, ?, ?, ?, ?, 0)");
  for (const job of fitting) {
    const linked = boardFromUrl(job.url);
    for (const { system, board } of linked ? [linked] : (byName.get(job.company) ?? [])) {
      const key = sourceKey({ system, board });
      if (known.has(key)) continue;
      room -= Number(add.run(key, system, board, job.company, `"${job.title}" at ${job.company} fits your search "${job.search}"`, at).changes);
      if (room <= 0) return;
    }
  }
}
