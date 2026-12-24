// The job list: every job Search has found, once, with all its links. Owns its
// tables and what a read of a source does to them: a job from several sources is one job, and it
// leaves the list when no source has it any more. Filtering it is find.ts's; whether the user
// applied to a job is the ledger's.

import type { DatabaseSync } from "node:sqlite";

import type { StoredPosting } from "../discovery/posting.ts";
import { isBoardSystem } from "../jobs/boards.ts";
import { mergeKey, normaliseCity } from "../jobs/dedupe.ts";
import type { NormalisedPosting, PostingSource, Source } from "../jobs/posting.ts";
import { factsOf } from "./facts.ts";

export type FoundPosting = NormalisedPosting & {
  /** The posting's own page on a portal, when `applyUrl` is the company's. */
  pageUrl?: string | undefined;
};

export interface FoundRead {
  postings: FoundPosting[];
  /** The company board this read was all of, which takes off what it no longer has; null for a search, or a read that failed or left entries out. */
  complete: { system: Source; board: string } | null;
}

/** Jobs not seen for this long are deleted, long after they left the list. */
const FORGOTTEN_MS = 90 * 86_400_000;

/** Which posting says what a job is, when several do: the company's own board, then the agency, then a portal. */
const authority = (source: PostingSource): number => (source === "bundesagentur" ? 2 : isBoardSystem(source as Source) ? 3 : 1);

type JobRow = { number: number; authority: number };

/** Takes one read of a source into the list and returns how many jobs it did not have; call it inside a transaction. */
export function takeFound(db: DatabaseSync, read: FoundRead, at: string): number {
  let added = 0;
  const linked = db.prepare("SELECT l.job AS number, j.authority FROM found_links l JOIN found_jobs j ON j.number = l.job WHERE l.id = ?");
  // Two openings of one name on one board are two jobs, so a job that has its own link from there is not the same.
  const same = db.prepare(
    `SELECT number, authority FROM found_jobs j WHERE merge_key = ? AND NOT EXISTS
     (SELECT 1 FROM found_links l WHERE l.job = j.number AND l.source = ? AND l.board = ? AND l.id <> ? AND l.gone = 0) ORDER BY number LIMIT 1`,
  );
  const add = db.prepare("INSERT INTO found_jobs (merge_key, company, title, place, city, kind, authority, first_seen, last_seen, dated) VALUES ('', '', '', '', '', '', 0, ?, ?, ?)");
  const describe = db.prepare(
    `UPDATE found_jobs SET merge_key = ?, company = ?, title = ?, place = ?, city = ?, kind = ?, level = ?, work_mode = ?, language = ?, german = ?, salary = ?,
     authority = ?, content = ?, posted_at = ?, dated = COALESCE(?, first_seen), matched = NULL WHERE number = ? AND (content IS NOT ? OR posted_at IS NOT ?)`,
  );
  const text = { drop: db.prepare("DELETE FROM found_text WHERE rowid = ?"), add: db.prepare("INSERT INTO found_text (rowid, title, company, place, body) VALUES (?, ?, ?, ?, ?)") };
  const seen = db.prepare("UPDATE found_jobs SET last_seen = MAX(last_seen, ?), closed = 0 WHERE number = ?");
  const link = db.prepare(
    `INSERT INTO found_links (id, job, source, board, url, page_url, company_page, seen_at, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET job = excluded.job, url = excluded.url, page_url = excluded.page_url, company_page = excluded.company_page, seen_at = MAX(seen_at, excluded.seen_at), detail = excluded.detail, gone = 0`,
  );

  for (const p of read.postings) {
    const key = keyFor(p);
    let job = (linked.get(p.id) ?? (key ? same.get(key, p.source, p.board, p.id) : undefined)) as JobRow | undefined;
    if (!job) {
      job = { number: Number(add.run(at, at, p.postedAt ?? at).lastInsertRowid), authority: 0 };
      added++;
    }
    if (authority(p.source) >= job.authority) {
      const f = factsOf(p);
      const content = `${p.id}:${p.contentHash}`;
      const changed = describe.run(
        key ?? "", p.company, p.title, p.location, normaliseCity(p.location), f.kind, f.level, f.workMode, f.language, f.german, f.salary && JSON.stringify(f.salary),
        authority(p.source), content, p.postedAt, p.postedAt, job.number, content, p.postedAt,
      ).changes;
      if (changed) {
        text.drop.run(job.number);
        text.add.run(job.number, p.title, p.company, p.location, p.description);
      }
    }
    seen.run(at, job.number);
    link.run(p.id, job.number, p.source, p.board, p.applyUrl, p.pageUrl && p.pageUrl !== p.applyUrl ? p.pageUrl : null, isBoardSystem(p.source as Source) ? 1 : 0, at, p.detailReadAt ? JSON.stringify(p) : null);
  }

  if (read.complete) {
    const has = new Set(read.postings.map((p) => p.id));
    const gone = db.prepare("UPDATE found_links SET gone = 1 WHERE id = ?");
    const rows = db.prepare("SELECT id FROM found_links WHERE source = ? AND board = ? AND gone = 0 AND seen_at <= ?").all(read.complete.system, read.complete.board, at) as { id: string }[];
    for (const { id } of rows) if (!has.has(id)) gone.run(id);
  }
  forget(db, at);
  return added;
}

/** Whether the list has a posting, by its stable id. */
export const inList = (db: DatabaseSync, id: string): boolean => db.prepare("SELECT 1 FROM found_links WHERE id = ?").get(id) !== undefined;

/** How many postings of a source were read since a time. */
export const readSince = (db: DatabaseSync, source: PostingSource, at: string): number => (db.prepare("SELECT count(*) AS n FROM found_links WHERE source = ? AND seen_at >= ?").get(source, at) as { n: number }).n;

/** What the same job from another source shares; null when the posting names too little to be sure. */
function keyFor(p: FoundPosting): string | null {
  const key = mergeKey(p);
  return key.split("|").every((part) => part !== "") ? key : null;
}

function forget(db: DatabaseSync, at: string): void {
  const before = new Date(Date.parse(at) - FORGOTTEN_MS).toISOString();
  const old = db.prepare("SELECT number FROM found_jobs WHERE last_seen < ?").all(before) as { number: number }[];
  for (const { number } of old) {
    db.prepare("DELETE FROM found_text WHERE rowid = ?").run(number);
    db.prepare("DELETE FROM found_links WHERE job = ?").run(number);
    db.prepare("DELETE FROM found_jobs WHERE number = ?").run(number);
  }
}

/** A posting whose details had a request of their own, as last read; undefined when there is none. */
export function foundDetail(db: DatabaseSync, id: string): StoredPosting | undefined {
  const row = db.prepare("SELECT detail FROM found_links WHERE id = ? AND detail IS NOT NULL").get(id) as { detail: string } | undefined;
  return row ? { ...(JSON.parse(row.detail) as NormalisedPosting), removedAt: null } : undefined;
}

/** Takes the job an address belongs to off the list, since its page says it is closed; it is back when a source lists it again. */
export function closeFound(db: DatabaseSync, url: string): void {
  db.prepare("UPDATE found_jobs SET closed = 1 WHERE number IN (SELECT job FROM found_links WHERE url = ? OR page_url = ?)").run(url, url);
}

/** Hides a job or shows it again; false when there is none of that number. */
export const hideFound = (db: DatabaseSync, number: number, hidden: boolean): boolean => db.prepare("UPDATE found_jobs SET hidden = ? WHERE number = ?").run(hidden ? 1 : 0, number).changes > 0;
