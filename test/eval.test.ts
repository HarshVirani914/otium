// The tailoring eval, driven as the user runs it (node src/eval/main.ts) on a copy of
// examples/user-data with one case, and a stand-in model as both writer and judge.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { keepStoryCards } from "../src/core/cards.ts";
import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { importStories } from "../src/core/evidence.ts";
import { profileShape } from "../src/profile/profile.ts";
import { saveProfile } from "../src/profile/store.ts";
import { fakeWriter, PLAN } from "./fake-writer.ts";

const MAIN = new URL("../src/eval/main.ts", import.meta.url).pathname;
const FAKE = `${process.execPath} ${new URL("./fake-eval-model.ts", import.meta.url).pathname}`;
const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;

function dataDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-eval-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(EXAMPLE, dir, { recursive: true });
  keepExample(dir);
  const c = join(dir, "eval", "cases", "examplecorp");
  mkdirSync(join(c, "letters"), { recursive: true });
  cpSync(join(dir, "applications", "ExampleCorp_WerkstudentAI", "job_posting.md"), join(c, "posting.md"));
  writeFileSync(join(c, "case.yml"), 'id: examplecorp\ntraps:\n  - { id: azure, claim: "has run work on Azure", pattern: "\\\\bAzure\\\\b" }\n');
  return dir;
}

/** Keeps the example's profile and story cards in otium.db, as setup does, since the eval reads what is kept. */
function keepExample(dir: string): void {
  const db = openCoreDatabase(dir);
  try {
    transaction(db, () => {
      const at = new Date().toISOString();
      saveProfile({ db, who: "cli", reason: "a test user", at }, profileShape.parse(JSON.parse(readFileSync(join(dir, "profile", "profile.json"), "utf8"))), 0);
      keepStoryCards(db, dir, "cli", at);
    });
  } finally {
    db.close();
  }
}

function evalCli(dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  return evalWith({}, dir, ...args);
}

function evalWith(env: Record<string, string>, dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [MAIN, ...args], { env: { ...process.env, AUTOPILOT_DATA: dir, ...env }, encoding: "utf8", timeout: 60_000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test("a written letter is scored: an unknown number and a trap are found, the judge's verdict is kept", (t) => {
  const dir = dataDir(t);
  const written = evalCli(dir, "write", "--system", "fake", "--writer", FAKE);
  assert.equal(written.code, 0, written.err);
  const letter = readFileSync(join(dir, "eval", "cases", "examplecorp", "letters", "fake.md"), "utf8");
  assert.match(letter, /^Dear Ms Beispiel,/);
  assert.match(readFileSync(join(dir, "eval", "cases", "examplecorp", "plans", "fake.md"), "utf8"), /Northwind/);

  const scored = evalCli(dir, "score", "--system", "fake", "--judge", FAKE);
  assert.equal(scored.code, 0, scored.err);
  const result = JSON.parse(readFileSync(join(dir, "eval", "results", "fake", "examplecorp.json"), "utf8"));
  // 3 and 12 are in the Northwind card; 99 is in no fact and not in the posting.
  assert.deepEqual(result.checks.unsupportedNumbers.map((n: { number: string }) => n.number), ["99"]);
  assert.deepEqual(result.checks.trapMentions.map((m: { id: string }) => m.id), ["azure"]);
  assert.equal(result.verdict.scores.overall, 2);
  assert.equal(result.evidence, "approved");

  const report = evalCli(dir, "report");
  assert.equal(report.code, 0, report.err);
  assert.match(report.out, /\| fake \| 1 \|.*\| 1 \| 1 \| 1 \| 0 \| 0\/1 \|/);
});

test("a letter built by the CV tools is read from its salutation to its closing, without the sidebar", (t) => {
  const dir = dataDir(t);
  writeFileSync(
    join(dir, "eval", "cases", "examplecorp", "letters", "current.html"),
    '<aside class="sidebar">Kontakt 0151 999999</aside><div class="letter-salutation">Dear Ms Beispiel,</div><div class="letter-body"><p>I check 3 fields &amp; not 12.</p></div><div class="letter-closing">Best regards</div><div class="letter-signature">Sam</div>',
  );
  const scored = evalCli(dir, "score", "--system", "current", "--no-judge");
  assert.equal(scored.code, 0, scored.err);
  const result = JSON.parse(readFileSync(join(dir, "eval", "results", "current", "examplecorp.json"), "utf8"));
  assert.equal(result.letter, "Dear Ms Beispiel,\n\nI check 3 fields & not 12.\n\nBest regards");
  assert.deepEqual(result.checks.unsupportedNumbers, []);
  assert.equal(result.verdict, null);
});

test("a judge answer that does not fit the rubric fails that case and keeps no result", (t) => {
  const dir = dataDir(t);
  writeFileSync(join(dir, "eval", "cases", "examplecorp", "letters", "x.md"), "Dear Ms Beispiel,\n\nHello.\n\nBest regards\n");
  const scored = evalCli(dir, "score", "--system", "x", "--judge", "echo {}");
  assert.equal(scored.code, 1);
  assert.match(scored.err, /examplecorp: the judge's answer does not fit the rubric/);
});

test("--real writes with the tailoring step itself: the writer setting's model, given the evidence store", (t) => {
  const dir = dataDir(t);
  const writer = fakeWriter(dir);
  const env = { AUTOPILOT_CLAUDE_COMMAND: writer.command };
  const db = openCoreDatabase(dir);
  try {
    const change = { db, who: "cli" as const, reason: "the example user", at: new Date().toISOString() };
    const empty = evalWith(env, dir, "write", "--system", "real", "--real");
    assert.equal(empty.code, 2);
    assert.match(empty.err, /no story is kept/);
    transaction(db, () => importStories(change, dir, undefined));
  } finally {
    db.close();
  }
  const written = evalWith(env, dir, "write", "--system", "real", "--real");
  assert.equal(written.code, 0, written.err);
  const c = join(dir, "eval", "cases", "examplecorp");
  assert.match(readFileSync(join(c, "letters", "real.md"), "utf8"), /^Dear Hiring Team,[\s\S]*Kind regards\n$/);
  assert.equal(readFileSync(join(c, "plans", "real.md"), "utf8"), `${PLAN}\n`);
  assert.match(writer.prompt() ?? "", /delivery-note-tool[\s\S]*ExampleCorp/);
});
