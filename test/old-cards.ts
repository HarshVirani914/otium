// The text table an earlier Otium kept, for tests of what is moved out of it. No command can make
// one any more, so it is seeded through SQL. Holds no test of its own.

import type { DatabaseSync } from "node:sqlite";

/** Makes the table anew, as a database of an earlier version still has it. */
export function makeOldCards(db: DatabaseSync): void {
  db.exec("CREATE TABLE IF NOT EXISTS core_story_cards (path TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, who TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (path, version))");
}
