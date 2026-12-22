// What is left of the stories and story cards an earlier Otium kept: the one-time profile move
// reads them, and opening the database writes them to a file in the user data directory and drops
// their tables. Owns that file; nothing writes a story any more.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

/** A story as it was kept; the fields the profile move reads. */
export interface Story {
  id: string;
  for_whom: string;
  dates: string;
  facts: { says: string; qualifiers: string[]; tools: string[] }[];
}

const TABLES = ["core_stories", "core_story_facts", "core_story_qualifiers", "core_story_facets", "core_story_absences", "core_story_proposals", "core_story_cards"];

const held = (db: DatabaseSync, table: string): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined;

type Row = Record<string, unknown>;
const rows = (db: DatabaseSync, sql: string, ...values: (string | number)[]): Row[] => db.prepare(sql).all(...values) as Row[];

/** The newest version of each kept story; none once their tables are gone. */
export function oldStories(db: DatabaseSync): Story[] {
  if (!held(db, "core_stories")) return [];
  return rows(db, "SELECT story, for_whom, dates, MAX(version) AS version FROM core_stories GROUP BY story ORDER BY story").map((s) => {
    const key = [s["story"] as string, s["version"] as number] as const;
    const facts = rows(db, "SELECT * FROM core_story_facts WHERE story = ? AND version = ? ORDER BY position", ...key).map((f) => ({
      says: f["says"] as string,
      tools: JSON.parse(f["tools"] as string) as string[],
      qualifiers: rows(db, "SELECT qualifier FROM core_story_qualifiers WHERE story = ? AND version = ? AND fact = ? ORDER BY position", ...key, f["fact"] as string).map((q) => q["qualifier"] as string),
    }));
    return { id: key[0], for_whom: s["for_whom"] as string, dates: s["dates"] as string, facts };
  });
}

/** Writes every kept story row to backup/stories.json, then drops the tables; does nothing once they are gone. */
export function retireStories(db: DatabaseSync, dataDir: string): void {
  const tables = TABLES.filter((t) => held(db, t));
  if (tables.length === 0) return;
  const kept = Object.fromEntries(tables.map((t) => [t, rows(db, `SELECT * FROM ${t}`)]));
  if (Object.values(kept).some((r) => r.length > 0)) {
    const folder = join(dataDir, "backup");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    let file = join(folder, "stories.json");
    for (let n = 2; existsSync(file); n++) file = join(folder, `stories-${n}.json`);
    writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  }
  for (const table of tables) db.exec(`DROP TABLE ${table}`);
}
