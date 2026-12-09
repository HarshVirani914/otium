// The tracker command (src/cv/main.ts tracker), driven as the user runs it against a scratch user data
// directory: it reads and writes the ledger the dashboard shows. Ported from the Resumes
// repository's cv/test/tracker.test.mjs.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { tracked } from "../src/core/by-hand.ts";
import { openCore } from "../src/core/core.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import type { LedgerJob } from "../src/core/ledger.ts";

const MAIN = new URL("../src/cv/main.ts", import.meta.url).pathname;

function dataDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-tracker-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "applications", "Acme_AI"), { recursive: true });
  writeFileSync(join(dir, "applications", "Acme_AI", "cv.content.yml"), "x");
  return dir;
}

function run(dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [MAIN, "tracker", ...args], { env: { ...process.env, AUTOPILOT_DATA: dir }, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function rows(dir: string): LedgerJob[] {
  const db = openCoreDatabase(dir);
  try {
    return tracked(db, { all: true });
  } finally {
    db.close();
  }
}

/** One command given to the core over the same directory, as the dashboard gives it. */
async function dashboard(dir: string, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const core = openCore(dir, () => new Date(), { stateDb: join(dir, "none.db") });
  try {
    return (await core.give(command, input, "dashboard")) as Record<string, any>;
  } finally {
    core.close();
  }
}

const addAcme = (dir: string, status = "Drafting") =>
  run(dir, "add", "--company", "Acme", "--role", "AI Intern", "--folder", "applications/Acme_AI", "--status", status);

test("add inserts once, set and note find the row by folder or name, and a bad status is refused", (t) => {
  const dir = dataDir(t);
  assert.equal(addAcme(dir).code, 0);
  assert.equal(run(dir, "add", "--company", "acme", "--role", "ai intern").code, 0, "the same company and role update the row");
  assert.equal(rows(dir).length, 1);
  assert.equal(run(dir, "set", "Acme_AI", "Applied").code, 0);
  assert.equal(run(dir, "note", "acme", "phone screen").code, 0);
  const [row] = rows(dir);
  assert.deepEqual([row?.status, row?.notes], ["Applied", "phone screen"]);

  const bad = run(dir, "set", "Acme_AI", "Dreaming");
  assert.equal(bad.code, 1);
  assert.match(bad.err, /✗ invalid status "Dreaming"/);
  assert.match(run(dir, "set", "nothing", "Applied").err, /no application matches "nothing"/);
});

test("list shows the active rows, and archived ones only with --all", (t) => {
  const dir = dataDir(t);
  addAcme(dir, "Rejected");
  run(dir, "add", "--company", "Beta", "--role", "Dev");
  run(dir, "archive", "Acme_AI");
  assert.doesNotMatch(run(dir, "list").out, /Acme/);
  assert.match(run(dir, "list", "--all").out, /Acme — AI Intern {2}\[archived\]/);
  assert.match(run(dir, "list").out, /Beta — Dev/);
});

test("archive moves the folder to applications/_archive and keeps the row", (t) => {
  const dir = dataDir(t);
  addAcme(dir, "Rejected");
  assert.equal(run(dir, "archive", "Acme_AI").code, 0);
  const [row] = rows(dir);
  assert.equal(row?.archived, true);
  assert.equal(row?.folder, join("applications", "_archive", "Acme_AI"));
  assert.ok(existsSync(join(dir, "applications", "_archive", "Acme_AI", "cv.content.yml")));
  assert.ok(!existsSync(join(dir, "applications", "Acme_AI")));
  assert.ok(!existsSync(join(dir, "applications", "TRACKER.md")), "there is no generated TRACKER.md any more");
});

test("clean is a dry run until --yes, and --delete removes folders only inside applications/ and keeps the entries", (t) => {
  const dir = dataDir(t);
  addAcme(dir, "Rejected");
  run(dir, "add", "--company", "Escape", "--role", "R", "--folder", "../outside", "--status", "Rejected");

  const dry = run(dir, "clean", "--delete");
  assert.match(dry.out, /Dry run/);
  assert.ok(existsSync(join(dir, "applications", "Acme_AI")));

  assert.equal(run(dir, "clean", "--delete", "--yes").code, 0);
  assert.deepEqual(rows(dir).map((r) => [r.company, r.archived, r.folder]), [["Acme", true, ""], ["Escape", true, ""]]);
  assert.ok(!existsSync(join(dir, "applications", "Acme_AI")));
  assert.match(run(dir, "clean", "--delete").out, /nothing to clean/);
  assert.doesNotMatch(run(dir, "list").out, /Acme/);
});

test("a change shows at once on the other side, whichever side made it", async (t) => {
  const dir = dataDir(t);
  addAcme(dir, "Applied");
  const [mine] = (await dashboard(dir, "list_applications"))["applications"];
  assert.deepEqual([mine.company, mine.status], ["Acme", "Applied"]);
  assert.equal(run(dir, "set", "Acme_AI", "Interviewing").code, 0);
  assert.equal((await dashboard(dir, "list_applications"))["applications"][0].status, "Interviewing");
  await dashboard(dir, "update_application", { job_id: mine.id, status: "Offer" });
  assert.match(run(dir, "list").out, /^Offer .*Acme — AI Intern/);
});

test("adding again changes only what is named, and a near title with another folder is refused", (t) => {
  const dir = dataDir(t);
  addAcme(dir, "Applied");
  assert.equal(run(dir, "add", "--company", "Acme", "--role", "AI Intern").code, 0);
  assert.equal(rows(dir)[0]?.status, "Applied", "an add that names no status leaves it");
  const near = run(dir, "add", "--company", "Acme GmbH", "--role", "AI Intern (m/w/d)", "--folder", "applications/Acme_Other");
  assert.equal(near.code, 1);
  assert.match(near.err, /already has Acme — AI Intern in applications\/Acme_AI/);
  assert.deepEqual(rows(dir).map((r) => r.folder), ["applications/Acme_AI"]);
});

test("adding a different role that shares a posting address or a near title changes no other entry", (t) => {
  const dir = dataDir(t);
  assert.equal(run(dir, "add", "--company", "Acme", "--role", "Data Engineer", "--url", "https://acme.com/careers/42", "--status", "Applied", "--folder", "applications/Acme_AI").code, 0);
  const url = run(dir, "add", "--company", "Acme", "--role", "Product Manager", "--url", "https://acme.com/careers/42", "--status", "Rejected");
  assert.equal(url.code, 1);
  assert.match(url.err, /Data Engineer/);
  assert.equal(run(dir, "add", "--company", "Beta", "--role", "Senior Backend Engineer", "--status", "Rejected").code, 0);
  const near = run(dir, "add", "--company", "Beta", "--role", "Senior Backend Engineer Python", "--status", "Applied");
  assert.equal(near.code, 1);
  assert.deepEqual(rows(dir).map((r) => [r.company, r.role, r.status]), [["Acme", "Data Engineer", "Applied"], ["Beta", "Senior Backend Engineer", "Rejected"]]);
});

test("a folder that cannot be archived leaves its entry as it was", (t) => {
  const dir = dataDir(t);
  addAcme(dir, "Rejected");
  mkdirSync(join(dir, "applications", "_archive", "Acme_AI"), { recursive: true });
  const res = run(dir, "archive", "Acme_AI");
  assert.equal(res.code, 1);
  assert.match(res.err, /already exists/);
  assert.deepEqual(rows(dir).map((r) => [r.archived, r.folder]), [[false, "applications/Acme_AI"]]);
});

test("processes opening an unmoved tracker at once move each row once", async (t) => {
  const dir = dataDir(t);
  writeFileSync(join(dir, "applications", "tracker.yml"), "- { company: Old, role: Engineer, status: Applied, notes: once }\n");
  const readers = Array.from({ length: 6 }, () =>
    new Promise<number | null>((done) => spawn(process.execPath, [MAIN, "tracker", "list"], { env: { ...process.env, AUTOPILOT_DATA: dir }, stdio: "ignore" }).on("close", done)),
  );
  assert.deepEqual(await Promise.all(readers), Array(6).fill(0));
  assert.deepEqual(rows(dir).map((r) => [r.company, r.notes]), [["Old", "once"]]);
});

test("processes writing at the same time lose no update", async (t) => {
  const dir = dataDir(t);
  run(dir, "list"); // creates otium.db once, so the writers race on rows, not on creation
  const writers = Array.from({ length: 12 }, (_, i) =>
    new Promise<number | null>((done) => {
      const child = spawn(process.execPath, [MAIN, "tracker", "add", "--company", `Company${i}`, "--role", "Engineer"], {
        env: { ...process.env, AUTOPILOT_DATA: dir },
        stdio: "ignore",
      });
      child.on("close", done);
    }),
  );
  assert.deepEqual(await Promise.all(writers), Array(12).fill(0));
  assert.equal(rows(dir).length, 12, "every row was kept");
});

test("a tracker.yml from before otium.db is imported once, then kept as tracker.yml.imported", (t) => {
  const dir = dataDir(t);
  const yml = join(dir, "applications", "tracker.yml");
  writeFileSync(
    yml,
    [
      "- company: Old Corp",
      "  role: Data Engineer",
      "  folder: applications/Old_DE",
      "  status: Applied",
      "  date_added: '2026-01-05'",
      "  date_status_changed: '2026-01-09'",
      "  archived: true",
      "  notes: from the yml",
      "",
    ].join("\n"),
  );
  assert.deepEqual(rows(dir).map((r) => [r.company, r.role, r.status, r.addedAt.slice(0, 10), r.folder, r.archived, r.channel, r.notes]), [
    ["Old Corp", "Data Engineer", "Applied", "2026-01-05", "applications/Old_DE", true, "manual", "from the yml"],
  ]);
  assert.ok(!existsSync(yml), "the old file is not read again");
  assert.ok(existsSync(`${yml}.imported`), "it is kept as a backup");

  writeFileSync(yml, "- company: Ignored\n  role: Row\n"); // a file that appears later is imported, too, without losing rows
  assert.deepEqual(rows(dir).map((r) => r.company).sort(), ["Ignored", "Old Corp"]);
  assert.ok(existsSync(`${yml}.imported-2`));
});

test("a tracker.yml that cannot be read stops the tracker and is left where it is", (t) => {
  const dir = dataDir(t);
  const yml = join(dir, "applications", "tracker.yml");
  writeFileSync(yml, "- company: [unclosed\n");
  const res = run(dir, "list");
  assert.equal(res.code, 1);
  assert.match(res.err, /Cannot read the tracker .*tracker\.yml/);
  assert.ok(existsSync(yml));
});
