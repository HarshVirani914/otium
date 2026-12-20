// The one-time move of the search settings an earlier Otium kept (titles, excluded words, places,
// freshness) into one saved search of the profile, named "Working student", so a user's runs
// behave the same until they edit or add searches. It is the only code that still reads those
// settings rows; the settings themselves no longer exist.

import type { DatabaseSync } from "node:sqlite";

import { appendEvent } from "../core/events.ts";
import { namesOf } from "../discovery/countries.ts";
import { profileShape, savedSearchShape } from "./profile.ts";
import { keptProfile } from "./store.ts";

const KEYS = ["search.titles.en", "search.titles.de", "search.exclusions", "search.locations.inside", "search.freshness_days"] as const;

/** A settings row's value, or undefined when the user never set it. */
function stored(db: DatabaseSync, key: string): unknown {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as unknown) : undefined;
}

const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);

/** Saves the old search settings as one saved search when a profile is kept with none; does nothing when no setting was ever set or the profile has searches. */
export function migrateSearches(db: DatabaseSync, now: Date = new Date()): void {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'settings'").get()) return;
  const kept = keptProfile(db);
  if (!kept || kept.profile.searches.length > 0) return;
  const [en, de, excluded, inside, days] = KEYS.map((key) => stored(db, key));
  const keywords = [...words(en), ...words(de)];
  if (keywords.length === 0) return;
  const places = words(inside);
  const germany = namesOf("Germany").map((n) => n.toLowerCase());
  const search = savedSearchShape.parse({
    id: "working-student",
    name: "Working student",
    enabled: true,
    keywords,
    excluded: words(excluded),
    places,
    country: places.some((p) => germany.includes(p.toLowerCase())) ? "Germany" : "",
    // Remote roles open to the region passed before, so they keep passing.
    remote: true,
    jobTypes: ["working-student", "internship"],
    postedWithinDays: typeof days === "number" ? days : null,
  });
  const profile = profileShape.parse({ ...kept.profile, searches: [search] });
  const at = now.toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (?, ?, 'migration', ?)").run(kept.version + 1, JSON.stringify(profile), at);
    appendEvent(db, { subject: { kind: "fact", id: "profile" }, kind: "searches_migrated", who: "migration", reason: "The search settings moved into one saved search of the profile.", change: { from: null, to: `1 saved search, ${keywords.length} keywords` }, at });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
