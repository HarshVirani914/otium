// The company list Search grows by itself: an employer whose job fits a saved search has its own
// board read from then on. Owns the table of these boards, their limit and that one the user removed
// stays away; the boards the user names are settings.

import type { DatabaseSync } from "node:sqlite";

import { sourceKey } from "../core/sources/list.ts";
import { boardFromUrl, type BoardRef, type BoardSystem } from "../discovery/registry.ts";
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

/**
 * Adds the boards that jobs from the agency and the portals link to, when the job fits one of
 * `searches` and the board is not in `known`, until the list holds `most`. The jobs must be matched.
 */
export function growCompanies(db: DatabaseSync, searches: SavedSearch[], known: ReadonlySet<string>, most: number, at: string): void {
  let room = most - foundBoards(db).length;
  if (room <= 0) return;
  const names = new Map(searches.map((s) => [s.id, s.name]));
  const jobs = db
    .prepare("SELECT j.title, j.company, j.fits, l.url FROM found_jobs j JOIN found_links l ON l.job = j.number WHERE l.company_page = 0 AND l.gone = 0 AND j.closed = 0 AND j.fits IS NOT NULL ORDER BY j.number")
    .all() as { title: string; company: string; fits: string; url: string }[];
  const add = db.prepare("INSERT OR IGNORE INTO found_boards (key, system, board, company, why, added_at, removed) VALUES (?, ?, ?, ?, ?, ?, 0)");
  for (const job of jobs) {
    const board = boardFromUrl(job.url);
    if (!board || known.has(sourceKey(board))) continue;
    const fit = (JSON.parse(job.fits) as Fit[]).find((f) => f.reason === null && names.has(f.search));
    if (!fit) continue;
    room -= Number(add.run(sourceKey(board), board.system, board.board, job.company, `"${job.title}" at ${job.company} fits your search "${names.get(fit.search)}"`, at).changes);
    if (room <= 0) return;
  }
}
