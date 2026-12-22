// What is left of the sentence library and story cards: the cards are written to a file and
// dropped, and no command reads a card or decides on proposed text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { COMMANDS } from "../src/core/commands.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { tempDir } from "./temp.ts";

test("opening writes the kept story cards to a file and then drops their table", (t) => {
  const data = tempDir(t, "cards-");
  openCoreDatabase(data).close();
  const db = openCoreDatabase(data);
  db.exec("CREATE TABLE core_story_cards (path TEXT, version INTEGER, content TEXT, who TEXT, note TEXT, at TEXT); INSERT INTO core_story_cards VALUES ('stories/acme.yml', 1, 'id: acme', 'user', '', 'x')");
  db.close();
  const after = openCoreDatabase(data);
  assert.equal(after.prepare("SELECT 1 FROM sqlite_master WHERE name = 'core_story_cards'").get(), undefined);
  after.close();
  assert.equal(JSON.parse(readFileSync(join(data, "backup", "stories.json"), "utf8"))["core_story_cards"][0].content, "id: acme");
});

test("no command reads a story card or decides on proposed library text", () => {
  assert.deepEqual(COMMANDS.map((c) => c.name).filter((n) => /story|provisional/.test(n)), []);
});
