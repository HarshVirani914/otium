// The one-time move of the keyword lists an earlier Otium kept for the Bundesagentur and the job
// portals into the queries of the saved searches, each to the searches whose kind of job it names.
// Portals that were read stay switched on. The profile's earlier version is kept, as always. It is
// the only code that still reads those settings rows; the settings themselves no longer exist.

import type { DatabaseSync } from "node:sqlite";

import { appendEvent } from "../core/events.ts";
import { roleType } from "../discovery/filters.ts";
import { SITES } from "../pacing/config.ts";
import { MOST_QUERIES, type SavedSearch } from "./profile.ts";

const SITES_KEY = "search.job_boards.sites";

/** Gives every saved search from before there were queries its own; does nothing once each has them. */
export function migrateQueries(db: DatabaseSync, now: Date = new Date()): void {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'settings'").get()) return;
  const row = db.prepare("SELECT version, data FROM core_profile ORDER BY version DESC LIMIT 1").get() as { version: number; data: string } | undefined;
  const profile = row ? (JSON.parse(row.data) as { searches?: (Omit<SavedSearch, "queries"> & { queries?: string[] })[] }) : null;
  if (!row || !profile?.searches?.some((s) => s.queries === undefined)) return;

  const stored = (key: string): unknown => {
    const kept = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
    return kept ? (JSON.parse(kept.value) as unknown) : undefined;
  };
  const edited = (stored("search.job_boards.searches") as { site: string; keywords: string; on: boolean }[] | undefined)?.filter((s) => s.on);
  const portal = edited?.map((s) => s.keywords) ?? (stored("search.job_boards.keywords") as string[] | undefined) ?? [];
  const old = [...new Set([...((stored("search.bundesagentur.keywords") as string[] | undefined) ?? []), ...portal].map((q) => q.trim()).filter(Boolean))];

  const asked = new Set<string>();
  const searches = profile.searches.map((s) => {
    if (s.queries !== undefined) return s;
    const mine = old.filter((title) => s.jobTypes.length === 0 || s.jobTypes.includes(roleType({ title })));
    const queries = (mine.length > 0 ? mine : s.keywords).slice(0, MOST_QUERIES);
    for (const q of queries) asked.add(q);
    return { ...s, queries };
  });
  // Only what was really read stays on: a portal was read when a search was on for it, whatever list named it.
  const sites = edited ? SITES.filter((site) => edited.some((s) => s.site === site)) : portal.length > 0 ? (stored(SITES_KEY) ?? SITES) : [];
  const left = old.filter((q) => !asked.has(q));
  const at = now.toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (?, ?, 'migration', ?)").run(row.version + 1, JSON.stringify({ ...profile, searches }), at);
    db.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'migration') ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").run(SITES_KEY, JSON.stringify(sites), at);
    appendEvent(db, { subject: { kind: "fact", id: "profile" }, kind: "queries_migrated", who: "migration", reason: "The keyword settings moved into the queries of the saved searches.", change: { from: null, to: `${asked.size} queries${left.length > 0 ? `; left out: ${left.join(", ")}` : ""}` }, at });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
