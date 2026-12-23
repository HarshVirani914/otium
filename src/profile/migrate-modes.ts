// The one-time choice for the saved searches of a time when every search was applied for: they keep
// being applied for, while a search added now only shows jobs unless the user says otherwise.

import type { DatabaseSync } from "node:sqlite";

import { appendEvent } from "../core/events.ts";

/** Marks every saved search from before there were modes as one to apply for; does nothing once each has a mode. */
export function migrateModes(db: DatabaseSync, now: Date = new Date()): void {
  const row = db.prepare("SELECT version, data FROM core_profile ORDER BY version DESC LIMIT 1").get() as { version: number; data: string } | undefined;
  const profile = row ? (JSON.parse(row.data) as { searches?: { mode?: string }[] }) : null;
  if (!row || !profile?.searches?.some((s) => s.mode === undefined)) return;
  const searches = profile.searches.map((s) => ({ ...s, mode: s.mode ?? "show-and-apply" }));
  const at = now.toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (?, ?, 'migration', ?)").run(row.version + 1, JSON.stringify({ ...profile, searches }), at);
    appendEvent(db, { subject: { kind: "fact", id: "profile" }, kind: "modes_migrated", who: "migration", reason: "The saved searches there were are still applied for.", change: { from: null, to: `${searches.length} searches` }, at });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
