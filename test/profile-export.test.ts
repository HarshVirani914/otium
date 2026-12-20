// export_profile and import_profile: the one file the profile leaves and enters the database by
// (profile/profile.json). The test gives commands and reads the files and refusals they leave.

import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { startCore } from "./core-kit.ts";

test("export_profile writes profile.json privately, keeps a copy of a file it replaces, and refuses a relative folder", async (t) => {
  const { http, data } = await startCore(t, {});
  const folder = mkdtempSync(join(tmpdir(), "otium-export-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));

  const first = await http.give("export_profile", { folder });
  assert.equal(first.refused, null, String(first.refused));
  const file = join(folder, "profile", "profile.json");
  assert.equal(first.data["file"], file);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).about.name, "Alex Muster");
  assert.equal(lstatSync(file).mode & 0o777, 0o600, "the file holds personal details: owner only");
  assert.equal(lstatSync(join(folder, "profile")).mode & 0o077, 0, "a folder it creates is owner only");

  const again = await http.give("export_profile", { folder });
  assert.match(String(again.data["backup"]), /profile\.json\.before-/);

  const relative = await http.give("export_profile", { folder: "elsewhere" });
  assert.equal(relative.refused, "Give the folder as an absolute path, not elsewhere.");
  assert.ok(!existsSync(join(data, "elsewhere")), "nothing is written for a relative folder");
});

test("export_profile never writes through a link", async (t) => {
  const { http } = await startCore(t, {});
  const folder = mkdtempSync(join(tmpdir(), "otium-export-"));
  const target = join(mkdtempSync(join(tmpdir(), "otium-elsewhere-")), "stolen.json");
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, "profile"));
  writeFileSync(target, "keep\n");
  symlinkSync(target, join(folder, "profile", "profile.json"));

  const answer = await http.give("export_profile", { folder });
  assert.match(String(answer.refused), /is a link/);
  assert.equal(readFileSync(target, "utf8"), "keep\n", "the file the link points at is untouched");
});

test("export_profile refuses a link that points nowhere yet, and a profile folder that is a link", async (t) => {
  const { http } = await startCore(t, {});
  const away = mkdtempSync(join(tmpdir(), "otium-elsewhere-"));
  t.after(() => rmSync(away, { recursive: true, force: true }));

  const dangling = mkdtempSync(join(tmpdir(), "otium-export-"));
  t.after(() => rmSync(dangling, { recursive: true, force: true }));
  mkdirSync(join(dangling, "profile"));
  const target = join(away, "not-there-yet.json");
  symlinkSync(target, join(dangling, "profile", "profile.json"));
  assert.match(String((await http.give("export_profile", { folder: dangling })).refused), /is a link/);
  assert.ok(!existsSync(target), "nothing is created where the dangling link points");

  const linked = mkdtempSync(join(tmpdir(), "otium-export-"));
  t.after(() => rmSync(linked, { recursive: true, force: true }));
  symlinkSync(away, join(linked, "profile"));
  assert.match(String((await http.give("export_profile", { folder: linked })).refused), /is a link/);
  assert.deepEqual(existsSync(join(away, "profile.json")), false, "nothing is written through the linked folder");
});
