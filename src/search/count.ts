// How many jobs of the list a search would fit, for one that is still being written. Counts by the
// same rules as the saved searches (fits.ts), so that saving it gives the same jobs. Saves nothing.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { rejectionReason, titlePasses } from "../discovery/filters.ts";
import { DEFAULT_FRESHNESS_DAYS } from "../discovery/queries.ts";
import type { Posting } from "../jobs/posting.ts";
import { answeredLogisticsOf } from "../profile/facts.ts";
import type { Profile, SavedSearch } from "../profile/profile.ts";
import type { SettingsReader } from "../settings/source.ts";
import { daysAgo, findJobs, findShape, sourcesOf } from "./find.ts";
import { configOf } from "./fits.ts";

export const countShape = z.strictObject({
  open: z.number().int().describe("How many open jobs were looked at."),
  fits: z.number().int(),
  leftOut: z.array(z.strictObject({ why: z.string(), jobs: z.number().int() })).describe("The jobs with a fitting title that something else rules out, by what it is, the most first."),
});

/** Counts the open jobs that fit the search, whether it is switched on or not. */
export function countSearch(db: DatabaseSync, settings: SettingsReader, profile: Profile, search: SavedSearch, keepDays: number, now: Date): z.infer<typeof countShape> {
  const sources = sourcesOf(db);
  const rows = (db.prepare("SELECT number, title FROM found_jobs WHERE closed = 0 AND hidden = 0 AND last_seen >= ?").all(daysAgo(now, keepDays)) as { number: number; title: string }[]).filter((r) => sources.has(r.number));
  if (search.filters) return { open: rows.length, fits: findJobs(db, findShape.parse({ ...search.filters, size: 1 }), { searches: [], keepDays }, now).total, leftOut: [] };

  const config = configOf(settings, profile, search);
  const anyTitle = { ...config, saved: config.saved.map((s) => ({ ...s, excluded: [] })) };
  const logistics = answeredLogisticsOf(profile);
  const from = daysAgo(now, search.postedWithinDays ?? DEFAULT_FRESHNESS_DAYS);
  // The texts are long and most titles do not fit, so only those that do are read in full.
  const full = db.prepare("SELECT j.company, j.title, j.place, j.posted_at, j.first_seen, j.dated, t.body FROM found_jobs j JOIN found_text t ON t.rowid = j.number WHERE j.number = ?");
  let fits = 0;
  const left = new Map<string, number>();
  for (const { number } of rows.filter((r) => titlePasses(r.title, anyTitle))) {
    const r = full.get(number) as { company: string; title: string; place: string; posted_at: string | null; first_seen: string; dated: string; body: string };
    const posting = { company: r.company, title: r.title, location: r.place, description: r.body, postedAt: r.posted_at, firstSeen: r.first_seen } as Posting;
    const why = rejectionReason(posting, logistics, config, now)?.split(":")[0] ?? (r.dated < from ? "freshness" : null);
    if (why === null) fits++;
    else left.set(why, (left.get(why) ?? 0) + 1);
  }
  return { open: rows.length, fits, leftOut: [...left].map(([why, jobs]) => ({ why, jobs })).sort((a, b) => b.jobs - a.jobs || a.why.localeCompare(b.why)) };
}
