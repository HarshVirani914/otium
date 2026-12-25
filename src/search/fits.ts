// Which saved searches each job of the list fits, and why it does not fit the others; one saved from
// the list's own filters is not matched here, since find.ts asks its filters. Owns keeping
// that up to date: a job is matched when it is new or changed, and every job again when a search
// or something of the profile it is matched by changes. How old a job may be for a search is asked
// when the list is read, since that changes by itself.

import type { DatabaseSync } from "node:sqlite";

import { transaction } from "../core/db.ts";
import { rejectionReason } from "../discovery/filters.ts";
import { loadSearch, type SearchConfig } from "../discovery/search.ts";
import type { Posting } from "../jobs/posting.ts";
import { answeredLogisticsOf } from "../profile/facts.ts";
import type { Profile, SavedSearch } from "../profile/profile.ts";
import type { SettingsReader } from "../settings/source.ts";
import { sha256Hex } from "../util/hash.ts";

export interface Fit {
  /** The saved search's id. */
  search: string;
  /** Why the job does not fit it; null when it does. */
  reason: string | null;
}

/** No search is this wide: its window is applied when the list is read. */
const ANY_AGE = 1_000_000;

/** A saved search as the only one there is, whatever its window. */
export const configOf = (settings: SettingsReader, profile: Profile, s: SavedSearch): SearchConfig => loadSearch(settings, { ...profile, searches: [{ ...s, enabled: true, postedWithinDays: ANY_AGE }] });

/** Matches the jobs that need it against the enabled saved searches; does nothing when all are matched. */
export function matchFound(db: DatabaseSync, settings: SettingsReader, profile: Profile, now: Date): void {
  const logistics = answeredLogisticsOf(profile);
  const searches = profile.searches.filter((s) => s.enabled && !s.filters).map((s) => ({ id: s.id, config: configOf(settings, profile, { ...s, name: s.id }) }));
  const by = sha256Hex(JSON.stringify([searches.map(({ id, config }) => [id, config.saved, config.dealbreakers, config.germanMaxLevel]), logistics]));
  const stale = db.prepare("SELECT 1 FROM found_jobs WHERE matched IS NOT ? LIMIT 1");
  if (!stale.get(by)) return;
  transaction(db, () => {
    const rows = db
      .prepare("SELECT j.number, j.company, j.title, j.place, j.posted_at, j.first_seen, t.body FROM found_jobs j JOIN found_text t ON t.rowid = j.number WHERE j.matched IS NOT ?")
      .all(by) as { number: number; company: string; title: string; place: string; posted_at: string | null; first_seen: string; body: string }[];
    const keep = db.prepare("UPDATE found_jobs SET fits = ?, matched = ? WHERE number = ?");
    for (const r of rows) {
      const posting = { company: r.company, title: r.title, location: r.place, description: r.body, postedAt: r.posted_at, firstSeen: r.first_seen } as Posting;
      const fits: Fit[] = searches.map(({ id, config }) => ({ search: id, reason: rejectionReason(posting, logistics, config, now) }));
      keep.run(JSON.stringify(fits), by, r.number);
    }
  });
}
