// The tailoring eval, driven as the user runs it (node src/eval/main.ts) on a copy of
// examples/user-data with one case, and a stand-in model as both writer and judge.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { approve, saveDraft } from "../src/basecv/store.ts";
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

const BULLET = "Built a tool that reads delivery notes and fills the shipment form.";

/** A stand-in for the writer and judge of a base CV letter: the writer picks the one base and its one bullet; the judge finds nothing. */
function baseModel(dir: string): { command: string; prompt: () => string } {
  const command = join(dir, "base-model.sh");
  const seen = `${command}.writer`;
  const writer = { base: "ai-engineer", headline: "AI Engineer", summary: "Builds LLM tools that dispatchers use every day.", sections: [{ ref: "experience:northwind_dev", bullets: ["b1"] }], skills: ["Python"], letter: { salutation: "Dear Ms Beispiel,", paragraphs: ["I built a tool that reads delivery notes and fills the shipment form."], closing: "Kind regards" } };
  writeFileSync(
    command,
    `#!/bin/bash\nin=$(cat)\ncase "$in" in\n"You check a job application"*)\necho '{"problems":[]}'\n;;\n*)\nprintf '%s' "$in" > "${seen}"\ncat <<'ANSWER'\n${JSON.stringify(writer)}\nANSWER\n;;\nesac\n`,
  );
  chmodSync(command, 0o755);
  return { command, prompt: () => readFileSync(seen, "utf8") };
}

/** Keeps one approved base CV for the example profile. Seeded through the store because the draft command needs a running service and a model. */
function approveExampleBase(dir: string): void {
  const db = openCoreDatabase(dir);
  try {
    const change = { db, who: "cli" as const, reason: "the example user", at: new Date().toISOString() };
    transaction(db, () => {
      saveDraft(change, "ai-engineer", "AI engineer", ["AI Engineer"], {
        headline: "AI engineer",
        summary: "Builds LLM tools that dispatchers use every day.",
        experience: [{ ref: "experience:northwind_dev", employer: "Northwind Logistics GmbH", title: "Working Student Software Development", location: "", start: "2025-11", end: "", bullets: [{ id: "b1", text: BULLET, from: "experience:northwind_dev" }] }],
        projects: [],
        education: [],
        skills: ["Python"],
        languages: [],
        certificates: [],
      });
      approve(change, "ai-engineer", 1);
    });
  } finally {
    db.close();
  }
}

test("--base writes the letter from an approved base CV, the way an application is made, and --base needs one", (t) => {
  const dir = dataDir(t);
  const model = baseModel(dir);
  const env = { AUTOPILOT_CLAUDE_COMMAND: model.command };
  const none = evalWith(env, dir, "write", "--system", "base", "--base");
  assert.equal(none.code, 2);
  assert.match(none.err, /no base CV is approved/);

  approveExampleBase(dir);
  const written = evalWith(env, dir, "write", "--system", "base", "--base");
  assert.equal(written.code, 0, written.err);
  const c = join(dir, "eval", "cases", "examplecorp");
  const letter = readFileSync(join(c, "letters", "base.md"), "utf8");
  assert.match(letter, /^Dear Ms Beispiel,[\s\S]*reads delivery notes[\s\S]*Kind regards\n$/);
  assert.match(letter, /20 hours/, "the paragraph code wrote from the posting and the profile");
  assert.match(readFileSync(join(c, "plans", "base.md"), "utf8"), /ai-engineer/);
  assert.match(model.prompt(), /Base "ai-engineer"/);

  // The letter is scored like any other: the eval's own stand-in judge answers, and the checks run.
  const scored = evalWith(env, dir, "score", "--system", "base", "--judge", FAKE);
  assert.equal(scored.code, 0, scored.err);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "eval", "results", "base", "examplecorp.json"), "utf8")).checks.unsupportedNumbers.map((n: { number: string }) => n.number), []);
});

const POINT = "ExampleCorp runs its own warehouse support desk in two languages.";

test("a case's company brief reaches the writer and the judge, alone and in one call", (t) => {
  const dir = dataDir(t);
  approveExampleBase(dir);
  const c = join(dir, "eval", "cases", "examplecorp");
  writeFileSync(join(c, "company_brief.json"), JSON.stringify([{ about: "company", text: POINT, source: "https://examplecorp.example/about" }]));
  const model = baseModel(dir);
  const written = evalWith({ AUTOPILOT_CLAUDE_COMMAND: model.command }, dir, "write", "--system", "base", "--base");
  assert.equal(written.code, 0, written.err);
  assert.ok(model.prompt().includes(POINT), "the writer is shown the brief");

  for (const oneCall of [[], ["--one-call"]]) {
    const seen = join(dir, `judged${oneCall.length}`);
    const scored = evalWith({ EVAL_PROMPT: seen }, dir, "score", "--system", "base", "--judge", FAKE, "--force", ...oneCall);
    assert.equal(scored.code, 0, scored.err);
    assert.ok(readFileSync(seen, "utf8").includes(POINT), `the judge is shown the brief ${oneCall.join()}`);
  }
});

test("a company brief that names no page stops the eval", (t) => {
  const dir = dataDir(t);
  writeFileSync(join(dir, "eval", "cases", "examplecorp", "company_brief.json"), JSON.stringify([{ about: "company", text: POINT }]));
  const run = evalCli(dir, "score", "--system", "x", "--no-judge");
  assert.equal(run.code, 2);
  assert.match(run.err, /names no page/);
});

test("--one-call judges every letter in one call to the judge", (t) => {
  const dir = dataDir(t);
  const cases = join(dir, "eval", "cases");
  cpSync(join(cases, "examplecorp"), join(cases, "second"), { recursive: true });
  writeFileSync(join(cases, "second", "case.yml"), readFileSync(join(cases, "second", "case.yml"), "utf8").replace("id: examplecorp", "id: second"));
  assert.equal(evalCli(dir, "write", "--system", "fake", "--writer", FAKE).code, 0);

  const calls = join(dir, "calls");
  const scored = evalWith({ EVAL_CALLS: calls }, dir, "score", "--system", "fake", "--judge", FAKE, "--one-call");
  assert.equal(scored.code, 0, scored.err);
  assert.equal(readFileSync(calls, "utf8").trim().split("\n").length, 1);
  for (const id of ["examplecorp", "second"]) assert.equal(JSON.parse(readFileSync(join(dir, "eval", "results", "fake", `${id}.json`), "utf8")).verdict.scores.overall, 2);
});

test("--no-step-judge writes a base letter without the pipeline's own judge call", (t) => {
  const dir = dataDir(t);
  approveExampleBase(dir);
  const model = baseModel(dir);
  // A judge that always finds a problem: were it asked, the writer would be asked to rewrite.
  writeFileSync(model.command, readFileSync(model.command, "utf8").replace('{"problems":[]}', '{"problems":[{"quote":"x","why":"the judge was asked"}]}'));
  const written = evalWith({ AUTOPILOT_CLAUDE_COMMAND: model.command }, dir, "write", "--system", "base", "--base", "--no-step-judge");
  assert.equal(written.code, 0, written.err);
  assert.doesNotMatch(readFileSync(join(dir, "eval", "cases", "examplecorp", "plans", "base.md"), "utf8"), /the judge was asked/);
});

test("--base, --real and --writer are three ways to write: one at a time", (t) => {
  const dir = dataDir(t);
  const both = evalCli(dir, "write", "--system", "x", "--base", "--real");
  assert.equal(both.code, 2);
  assert.match(both.err, /give one of --writer, --real or --base/);
});
