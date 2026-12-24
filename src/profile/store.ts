// The kept profile: each save is a new version in otium.db. Owns the core_profile table; what a
// profile holds is profile.ts's.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { appendEvent } from "../core/events.ts";
import { Refusal } from "../core/refusal.ts";
import type { Change } from "../core/change.ts";
import { profileShape, type Profile } from "./profile.ts";

export interface Kept {
  version: number;
  at: string;
  profile: Profile;
}

/** The newest profile, or null before the first save. */
export function keptProfile(db: DatabaseSync): Kept | null {
  const row = db.prepare("SELECT version, at, data FROM core_profile ORDER BY version DESC LIMIT 1").get() as { version: number; at: string; data: string } | undefined;
  return row ? { version: row.version, at: row.at, profile: profileShape.parse(JSON.parse(row.data)) } : null;
}

/** The profile with an id for every search that has none, made from its name, so that each can be asked for by it. */
function named(profile: Profile): Profile {
  const taken = new Set(profile.searches.map((s) => s.id));
  const idFor = (name: string): string => {
    const plain = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "search";
    let id = plain;
    for (let n = 2; taken.has(id); n++) id = `${plain}-${n}`;
    taken.add(id);
    return id;
  };
  return { ...profile, searches: profile.searches.map((s) => (s.id === "" ? { ...s, id: idFor(s.name) } : s)) };
}

/**
 * Saves a new version; refused when `basedOn` is not the newest (0 before the first), so no edit overwrites another
 * unseen, when an enabled search has no query, and when one saved from the job list is to be applied for.
 */
export function saveProfile(c: Change, profile: Profile, basedOn: number): number {
  const newest = keptProfile(c.db)?.version ?? 0;
  if (basedOn !== newest) throw new Refusal("The profile changed since you opened it. Load it again, then save.");
  const silent = profile.searches.find((s) => s.enabled && !s.filters && s.queries.length === 0);
  if (silent) throw new Refusal(`The search "${silent.name}" asks for nothing. Add at least one query, such as a job title, or switch it off.`);
  const listed = profile.searches.find((s) => s.filters && s.mode !== "show");
  // Autopilot picks jobs by a search's titles, places and kinds, not by these filters, so it would apply to others.
  if (listed) throw new Refusal(`The search "${listed.name}" was saved from the job list and only shows jobs. Add a search on the Profile page to apply for its jobs.`);
  const version = newest + 1;
  c.db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (?, ?, ?, ?)").run(version, JSON.stringify(named(profileShape.parse(profile))), c.who, c.at);
  appendEvent(c.db, { subject: { kind: "fact", id: "profile" }, kind: "profile_saved", who: c.who, reason: c.reason, change: { from: newest ? `version ${newest}` : null, to: `version ${version}` }, at: c.at });
  return version;
}

/** The newest profile, read on its own connection to the user data directory's otium.db; refused before the first save. */
export function readProfile(dataDir: string): Profile {
  const file = join(dataDir, "otium.db");
  const db = existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null;
  try {
    db?.exec("PRAGMA busy_timeout = 10000;");
    const kept = db ? keptProfile(db) : null;
    if (!kept) throw new Refusal("No profile is kept yet. Fill it in on the Profile page, then run again.");
    return kept.profile;
  } finally {
    db?.close();
  }
}
