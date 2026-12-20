// The one-time move of the search settings an earlier Otium kept (titles, excluded words, places,
// freshness) into one saved search named "Working student", so the user's runs behave the same
// until they edit or add searches. Seeded through SQL because those settings no longer exist.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { openCoreDatabase } from "../src/core/db.ts";
import { profileShape } from "../src/profile/profile.ts";
import { Settings } from "../src/settings/store.ts";
import { keptProfile } from "../src/profile/store.ts";
import { fixtureProfile } from "./fixture-boards.ts";

const AT = "2026-12-01T09:00:00.000Z";

function seed(dir: string, withProfile: boolean, rows: Record<string, unknown>): void {
  const db = openCoreDatabase(dir);
  if (withProfile) {
    const { searches: _gone, ...rest } = fixtureProfile();
    db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (1, ?, 'user', ?)").run(JSON.stringify({ ...rest, searches: [] }), AT);
  }
  db.close();
  Settings.open(dir).close();
  const raw = new DatabaseSync(join(dir, "otium.db"));
  for (const [key, value] of Object.entries(rows)) raw.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'user')").run(key, JSON.stringify(value), AT);
  raw.close();
}

test("the search settings become one saved search, once, and the user's other searches stay", () => {
  const dir = mkdtempSync(join(tmpdir(), "otium-search-move-"));
  try {
    seed(dir, true, { "search.titles.en": ["AI", "Machine Learning"], "search.titles.de": ["KI"], "search.exclusions": ["Sales"], "search.locations.inside": ["Berlin", "Germany"], "search.freshness_days": 14 });
    openCoreDatabase(dir).close();
    const kept = keptProfile(openCoreDatabase(dir))!;
    assert.equal(kept.version, 2);
    assert.deepEqual(kept.profile.searches.map((s) => s.name), ["Working student"]);
    const [search] = kept.profile.searches;
    assert.deepEqual([search!.keywords, search!.excluded, search!.places, search!.postedWithinDays, search!.enabled], [["AI", "Machine Learning", "KI"], ["Sales"], ["Berlin", "Germany"], 14, true]);
    assert.deepEqual(search!.jobTypes, ["working-student", "internship"]);
    openCoreDatabase(dir).close();
    assert.equal(keptProfile(openCoreDatabase(dir))!.version, 2, "a second open changes nothing");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a profile with a search already, or settings that were never set, is left alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "otium-search-move-"));
  try {
    seed(dir, true, {});
    openCoreDatabase(dir).close();
    assert.equal(keptProfile(openCoreDatabase(dir))!.version, 1, "nothing was set, nothing is moved");
    const db = openCoreDatabase(dir);
    const profile = profileShape.parse({ ...fixtureProfile() });
    db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (2, ?, 'user', ?)").run(JSON.stringify(profile), AT);
    db.close();
    const raw = new DatabaseSync(join(dir, "otium.db"));
    raw.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('search.titles.en', '[\"AI\"]', ?, 'user')").run(AT);
    raw.close();
    openCoreDatabase(dir).close();
    assert.equal(keptProfile(openCoreDatabase(dir))!.version, 2, "the user's own searches are not touched");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
