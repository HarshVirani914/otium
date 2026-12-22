// The CV commands (src/cv/main.ts fit, build, ats-check), driven as the pipeline and the user run
// them, on a copy of examples/user-data with the profile and an approved base CV in otium.db.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parse, stringify } from "yaml";

import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { profileShape } from "../src/profile/profile.ts";
import { keptProfile, saveProfile } from "../src/profile/store.ts";
import { Settings } from "../src/settings/store.ts";
import { cvView, letterView } from "../src/tailoring/documents.ts";
import { seedApprovedBase } from "./approved-base.ts";
import { tempDir } from "./temp.ts";

const MAIN = new URL("../src/cv/main.ts", import.meta.url).pathname;
const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;
const APP = "applications/ExampleCorp_WerkstudentAI";

function dataDir(t: TestContext): string {
  const dir = tempDir(t, "autopilot-cv-");
  cpSync(EXAMPLE, dir, { recursive: true });
  const db = openCoreDatabase(dir);
  transaction(db, () => {
    const profile = profileShape.parse(JSON.parse(readFileSync(join(dir, "profile", "profile.json"), "utf8")));
    saveProfile({ db, who: "cli", reason: "the test's profile", at: new Date().toISOString() }, profile, keptProfile(db)?.version ?? 0);
  });
  db.close();
  seedApprovedBase(dir);
  return dir;
}

function cv(dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  return cvWith({}, dir, ...args);
}

function cvWith(env: Record<string, string>, dir: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [MAIN, ...args], { env: { ...process.env, AUTOPILOT_DATA: dir, ...env }, encoding: "utf8", timeout: 120_000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** Rewrites the sample posting's front matter with `changes` (null removes a field). */
function posting(dir: string, changes: Record<string, unknown>): void {
  const file = join(dir, APP, "job_posting.md");
  const [, fm, body] = readFileSync(file, "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  const jd = { ...(parse(fm ?? "") as Record<string, unknown>), ...changes };
  for (const [k, v] of Object.entries(changes)) if (v === null) delete jd[k];
  writeFileSync(file, `---\n${stringify(jd, { version: "1.1" })}---\n${body ?? ""}`);
}

test("the CV program has no command that selects, checks or proposes library text", (t) => {
  const dir = dataDir(t);
  for (const command of ["select", "check-truth", "provisional"]) assert.equal(cv(dir, command, APP).code, 1, command);
});

test("fit reads the profile and the approved bases: a move, an excluded role type, a must-have they hold", (t) => {
  const dir = dataDir(t);
  const rows = (): string => {
    const run = cv(dir, "fit", APP);
    assert.equal(run.code, 0, run.err);
    return readFileSync(join(dir, APP, "fit.md"), "utf8");
  };
  posting(dir, { city: "Hamburg", work_mode: "on-site" });
  assert.match(rows(), /\| Location \| compatible with plan \| on-site in Hamburg: needs a move/);

  posting(dir, { city: "Nürnberg", role_type: "thesis", must_haves: ["Python", "Kubernetes ist ein Plus"] });
  const fit = rows();
  assert.match(fit, /\| Role type \| not compatible \|/);
  assert.match(fit, /\| Python \| have \| python \|/);
  assert.match(fit, /\| Kubernetes ist ein Plus \| (preference|needs judgement) \|/);
});

const pdfTools = spawnSync("pdftotext", ["-v"]).error === undefined;

test("build writes a one-page CV and letter from the written pages, and ats-check reads them", { skip: pdfTools ? false : "needs poppler (pdftotext)" }, (t) => {
  const dir = dataDir(t);
  const db = openCoreDatabase(dir);
  const profile = keptProfile(db)!.profile;
  db.close();
  const answer = { headline: "AI engineer", summary: "Builds tools in Python.", entries: [{ id: "experience:1", bullets: ["Built tools in Python that the team uses every day."] }], skills: [{ group: "Skills", items: ["Python"] }], letter: { salutation: "Dear team,", paragraphs: ["I build tools in Python."], closing: "Kind regards" } };
  writeFileSync(join(dir, APP, "cv.json"), JSON.stringify(cvView(profile, answer, "ExampleCorp GmbH", "en", dir)));
  writeFileSync(join(dir, APP, "cover-letter.json"), JSON.stringify(letterView(profile, answer.letter, "ExampleCorp GmbH", "en", "2026-11-20", dir)));
  const built = cv(dir, "build", APP);
  assert.equal(built.code, 0, built.err);
  assert.match(built.out, /cv.pdf: 1 page/);
  for (const f of ["cv.html", "cv.pdf", "cover-letter.html", "cover-letter.pdf"]) assert.ok(existsSync(join(dir, APP, f)), f);
  const ats = cv(dir, "ats-check", APP);
  assert.equal(ats.code, 0, ats.err);
});

test("write makes the CV and letter for a posting found by hand, from the approved base CV", (t) => {
  const dir = dataDir(t);
  const command = join(dir, "model.sh");
  const answer = { base: "ai-engineer", headline: "AI engineer", summary: "Builds tools in Python.", sections: [{ ref: "experience:northwind_dev", bullets: ["b1"] }], skills: ["Python"], letter: { salutation: "Dear Ms Beispiel,", paragraphs: ["I built tools in Python that the team uses every day."], closing: "Kind regards" } };
  writeFileSync(command, `#!/bin/bash\nin=$(cat)\ncase "$in" in\n"You check a job application"*)\necho '{"problems":[]}'\n;;\n*)\ncat <<'ANSWER'\n${JSON.stringify(answer)}\nANSWER\n;;\nesac\n`);
  chmodSync(command, 0o755);
  const settings = Settings.open(dir);
  settings.apply({ set: { "models.judge": "claude" } }, "cli");
  settings.close();

  const run = cvWith({ AUTOPILOT_CLAUDE_COMMAND: command }, dir, "write", APP);
  assert.equal(run.code, 0, run.err);
  assert.match(run.out, /written from the base CV/);
  for (const f of ["cv.json", "cover-letter.json"]) assert.ok(existsSync(join(dir, APP, f)), f);
});
