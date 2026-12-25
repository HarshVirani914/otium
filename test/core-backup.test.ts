// The backup the user asks for: one file that opens as a database with everything in it.

import assert from "node:assert/strict";
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { startCore } from "./core-kit.ts";

test("a backup holds what is stored, is readable by the user alone, and agents cannot ask for one", async (t) => {
  const { http, mcp, data } = await startCore(t);
  assert.equal((await http.give("add_application", { company: "Acme", role: "ML Intern" })).refused, null);
  const { data: made, refused } = await http.give("back_up", {});
  assert.equal(refused, null);
  const { file, bytes } = made as { file: string; bytes: number };
  assert.ok(file.startsWith(join(data, "backup")), file);
  assert.equal(statSync(file).size, bytes);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const copy = new DatabaseSync(file, { readOnly: true });
  t.after(() => copy.close());
  assert.equal(copy.prepare("PRAGMA integrity_check").get()?.["integrity_check"], "ok");
  assert.equal(copy.prepare("SELECT company FROM core_ledger").get()?.["company"], "Acme");
  assert.notEqual((await mcp.give("back_up", {})).refused, null);
});

test("a backup that cannot be written is refused and leaves nothing behind", async (t) => {
  const { http, data } = await startCore(t);
  writeFileSync(join(data, "backup"), "in the way");
  assert.match((await http.give("back_up", {})).refused ?? "", /^No backup was made/);
  assert.deepEqual(readdirSync(data).filter((f) => f.startsWith("otium-")), []);
});
