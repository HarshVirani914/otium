// The one-time move of the profile an earlier Otium kept as YAML text (a row of the story card
// table) into core_profile. Owns the backup taken first, the merge that never replaces a value
// the user set, and the event that reports what was filled and what differed; it runs at most
// once per database and is the only code that still reads that text.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { appendEvent } from "../core/events.ts";
import { listStories, storyOf } from "../core/evidence.ts";
import { importOld } from "./import-old.ts";
import { profileShape, type Profile } from "./profile.ts";
import { keptProfile } from "./store.ts";

const OLD_PROFILE = "profile/personal_profile.yml";
const KIND = "profile_migrated";

interface Conflict {
  field: string;
  kept: string;
  old: string;
}

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const empty = (v: unknown): boolean => v === "" || v === null || v === undefined || v === false || (Array.isArray(v) && v.length === 0) || (isObject(v) && Object.keys(v).length === 0);
const shown = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v)).slice(0, 80);

/** How an entry of each list is told from another, so a field the user left empty is filled in the entry that is the same one. */
const SAME: Record<string, (e: Obj) => string> = {
  experience: (e) => `${e["company"]}|${e["title"]}`,
  projects: (e) => String(e["title"]),
  research: (e) => String(e["title"]),
  education: (e) => `${e["school"]}|${e["degree"]}`,
  languages: (e) => String(e["name"]),
  certifications: (e) => String(e["name"]),
  awards: (e) => String(e["name"]),
};

/** `mine` with every empty value taken from `old`; a value both have and differ in stays `mine` and is listed. */
function fill(mine: unknown, old: unknown, path: string, filled: string[], conflicts: Conflict[]): unknown {
  if (empty(mine)) {
    if (!empty(old)) filled.push(path);
    return empty(old) ? mine : old;
  }
  if (isObject(mine) && isObject(old)) {
    const out: Obj = { ...mine };
    for (const key of Object.keys(old)) out[key] = fill(mine[key], old[key], path ? `${path}.${key}` : key, filled, conflicts);
    return out;
  }
  const same = SAME[path];
  if (Array.isArray(mine) && Array.isArray(old) && same && mine.every(isObject) && old.every(isObject)) {
    const out = mine.map((entry) => {
      const match = old.find((o) => same(o as Obj) === same(entry as Obj));
      return match ? fill(entry, match, `${path}[${same(entry as Obj)}]`, filled, conflicts) : entry;
    });
    for (const o of old) if (!mine.some((entry) => same(entry as Obj) === same(o as Obj))) conflicts.push({ field: path, kept: "", old: shown(same(o as Obj)) });
    return out;
  }
  if (JSON.stringify(mine) !== JSON.stringify(old)) conflicts.push({ field: path, kept: shown(mine), old: shown(old) });
  return mine;
}

const stamp = (at: Date): string => at.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/** Moves the earlier profile text into core_profile once; takes a backup of otium.db first, and does nothing when there is no text or the move ran. */
export function migrateProfile(db: DatabaseSync, dataDir: string, now: Date = new Date()): void {
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'core_story_cards'").get();
  if (!table) return;
  const row = db.prepare("SELECT content FROM core_story_cards WHERE path = ? ORDER BY version DESC LIMIT 1").get(OLD_PROFILE) as { content: string } | undefined;
  if (!row || db.prepare("SELECT 1 FROM core_events WHERE kind = ?").get(KIND)) return;

  const backup = join(dataDir, `otium.db.before-one-profile-${stamp(now)}`);
  if (!existsSync(backup)) db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);

  const stories = listStories(db).map((s) => storyOf(db, s.id).story);
  const old = importOld(row.content, stories);
  const kept = keptProfile(db);
  const filled: string[] = [];
  const conflicts: Conflict[] = [];
  const merged: Profile = kept ? profileShape.parse(fill(kept.profile, old, "", filled, conflicts)) : old;
  const at = now.toISOString();

  db.exec("BEGIN IMMEDIATE");
  try {
    if (!kept || filled.length > 0) {
      const version = (kept?.version ?? 0) + 1;
      db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (?, ?, 'migration', ?)").run(version, JSON.stringify(merged), at);
    }
    appendEvent(db, { subject: { kind: "fact", id: "profile" }, kind: KIND, who: "migration", reason: "The profile an earlier Otium kept as text moved into the one profile; backup beside otium.db.", change: { from: null, to: JSON.stringify({ filled: filled.length, conflicts }) }, at });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
