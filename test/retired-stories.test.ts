// What becomes of the stories an earlier Otium kept: written to a file in the user data directory,
// then dropped, and no command reads or writes a story any more.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { COMMANDS } from "../src/core/commands.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { tempDir } from "./temp.ts";

const tables = (db: ReturnType<typeof openCoreDatabase>): string[] =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'core_stor%' AND name <> 'core_story_cards'").all() as { name: string }[]).map((t) => t.name);

test("opening writes the kept stories to a file and then drops their tables", (t) => {
  const data = tempDir(t, "stories-");
  openCoreDatabase(data).close();
  const file = join(data, "backup", "stories.json");
  assert.equal(existsSync(file), false, "nothing was kept, so nothing is written");

  const db = openCoreDatabase(data);
  db.exec("CREATE TABLE core_stories (story TEXT, version INTEGER, role TEXT); INSERT INTO core_stories VALUES ('acme', 1, 'Intern')");
  db.close();
  const after = openCoreDatabase(data);
  assert.deepEqual(tables(after), []);
  after.close();
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8"))["core_stories"], [{ story: "acme", version: 1, role: "Intern" }]);
});

test("no command reads or writes a story", () => {
  assert.deepEqual(COMMANDS.map((c) => c.name).filter((n) => /story|stories|evidence/.test(n) && !/story_card/.test(n)), []);
});
