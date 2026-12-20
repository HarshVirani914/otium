// The logistics paragraph code builds for every letter, driven through the CV commands on a
// copy of examples/user-data: what it says for each case, and what check-truth rejects.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { parse, stringify } from "yaml";

const MAIN = new URL("../src/cv/main.ts", import.meta.url).pathname;
const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;
const APP = "applications/ExampleCorp_WerkstudentAI";

type Block = { text?: string; lib?: string; logistics?: boolean };
type Letter = { meta: { written?: boolean; logistics_gaps?: string[] }; sidebar_bewerbung: string[]; body: { blocks: Block[] } };

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-logistics-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(EXAMPLE, dir, { recursive: true });
  // The CV builder still reads its own YAML profile (until the base CVs replace it); a user's data folder no longer holds one.
  copyFileSync(new URL("./fixtures/old-profile.yml", import.meta.url).pathname, join(dir, "profile", "personal_profile.yml"));
  const cv = (...args: string[]) => spawnSync(process.execPath, [MAIN, ...args], { env: { ...process.env, AUTOPILOT_DATA: dir }, encoding: "utf8", timeout: 120_000 });
  const file = (name: string): string => join(dir, APP, name);
  const posting = (changes: Record<string, unknown>): void => {
    const [, fm, body] = readFileSync(file("job_posting.md"), "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
    writeFileSync(file("job_posting.md"), `---\n${stringify({ ...(parse(fm ?? "") as object), ...changes }, { version: "1.1" })}---\n${body}`);
  };
  const profile = (change: (doc: any) => void): void => {
    const path = join(dir, "profile/personal_profile.yml");
    const doc = parse(readFileSync(path, "utf8"));
    change(doc);
    writeFileSync(path, stringify(doc));
  };
  const letter = (): Letter => parse(readFileSync(file("cover-letter.content.yml"), "utf8")) as Letter;
  const select = (): { text: string; gaps: string[] } => {
    const r = cv("select", APP);
    assert.equal(r.status, 0, r.stderr);
    const found = letter().body.blocks.filter((b) => b.logistics);
    assert.equal(found.length, 1, "one logistics paragraph");
    return { text: found[0]!.text!, gaps: letter().meta.logistics_gaps ?? [] };
  };
  const edit = (change: (doc: Letter) => void): string[] => {
    const doc = letter();
    change(doc);
    writeFileSync(file("cover-letter.content.yml"), stringify(doc));
    return (JSON.parse(cv("check-truth", APP, "--json").stdout) as { errors: string[] }).errors;
  };
  return { posting, profile, letter, select, edit };
}

test("a student's paragraph gives start, hours, commute and availability, in the letter's language", (t) => {
  const { posting, select, edit } = setup(t);
  assert.equal(
    select().text,
    "I can start on 1 December 2026. I can work 20 hours a week during term and 40 hours a week in the breaks. I am available as a student until September 2027. I live in Nürnberg.",
  );
  assert.deepEqual(edit(() => {}), []);
  posting({ cv_lang: "de", city: "Erlangen" });
  assert.equal(
    select().text,
    "Ich kann am 1. Dezember 2026 beginnen. In der Vorlesungszeit kann ich 20 Stunden pro Woche arbeiten, in der vorlesungsfreien Zeit 40 Stunden. Als Student stehe ich bis September 2027 zur Verfügung. Ich wohne in Pendelnähe zu Erlangen.",
  );
  assert.deepEqual(edit(() => {}), []);
});

test("a student never gets a full-time line, whatever the role", (t) => {
  const { posting, letter, select } = setup(t);
  for (const lang of ["en", "de"]) {
    posting({ cv_lang: lang, role_type: "full-time", hours_per_week: 40 });
    const { text, gaps } = select();
    assert.doesNotMatch(text, /full[- ]?time|vollzeit/i);
    assert.doesNotMatch(letter().sidebar_bewerbung.join("\n"), /full[- ]?time|vollzeit/i);
    assert.match(text, /20/);
    assert.match(gaps.join("\n"), /full-time/);
  }
});

test("someone who is not a student says full-time for a full-time role", (t) => {
  const { posting, profile, select } = setup(t);
  profile((p) => delete p.logistics.weekly_hours);
  posting({ role_type: "full-time", hours_per_week: 40 });
  assert.deepEqual(select(), { text: "I can start on 1 December 2026. I can work full-time. I live in Nürnberg.", gaps: [] });
});

test("a contract longer than the user's availability is handed over as a gap", (t) => {
  const { posting, select } = setup(t);
  posting({ duration_months: 6 });
  assert.deepEqual(select().gaps, []);
  posting({ duration_months: 18 });
  assert.deepEqual(select().gaps, ["The contract runs 18 months, until May 2028; the candidate is available only until September 2027."]);
});

test("relocation, commute and remote each say where the user will work from", (t) => {
  const { posting, profile, select } = setup(t);
  posting({ city: "Hamburg", work_mode: "on-site" });
  assert.match(select().text, /I am happy to relocate to Hamburg\./);
  posting({ cv_lang: "de" });
  assert.match(select().text, /Für die Stelle ziehe ich gern nach Hamburg\./);
  posting({ cv_lang: "en", city: "Erlangen" });
  assert.match(select().text, /I live within commuting distance of Erlangen\./);
  posting({ work_mode: "remote" });
  assert.match(select().text, /I would work remotely from Nuremberg\./);
  profile((p) => (p.logistics.relocation.willing = false));
  posting({ city: "Hamburg", work_mode: "on-site" });
  const unwilling = select();
  assert.match(unwilling.text, /I live in Nuremberg\./);
  assert.doesNotMatch(unwilling.text, /relocate/);
  assert.match(unwilling.gaps.join("\n"), /does not relocate/);
});

test("check-truth fails a letter whose logistics differ from the built ones", (t) => {
  const { select, edit } = setup(t);
  const built = select().text;
  const changes: [string, string][] = [
    ["1 December 2026", "1 October 2026"],
    ["20 hours", "40 hours"],
    ["I live in Nürnberg.", "I am happy to relocate to Berlin."],
    ["September 2027", "September 2029"],
    ["I live in Nürnberg.", "I live in Nürnberg. I have a work permit."],
  ];
  for (const [from, to] of changes) {
    select();
    const errors = edit((l) => (l.body.blocks.find((b) => b.logistics)!.text = built.replace(from, to)));
    assert.match(errors.join("\n"), /logistics paragraph differs/, to);
  }
  select();
  assert.match(edit((l) => (l.body.blocks = l.body.blocks.filter((b) => !b.logistics))).join("\n"), /exactly one logistics paragraph/);
});

test("check-truth fails a written letter that states logistics outside the built paragraph", (t) => {
  const { select, edit } = setup(t);
  const written = (sentence: string): string[] => {
    select();
    return edit((l) => {
      l.meta.written = true;
      l.body.blocks = [{ text: sentence }, l.body.blocks.find((b) => b.logistics)!];
    });
  };
  const claims = [
    "I can start in two weeks.",
    "I can work 40 hours a week.",
    "I am available full-time.",
    "I am happy to relocate to Berlin.",
    "I hold a valid work permit.",
    "I am available for twelve months.",
    "Ich kann ab sofort anfangen.",
    "Ich kann 40 Stunden pro Woche arbeiten.",
    "Ich stehe in Vollzeit zur Verfügung.",
    "Ich ziehe gern nach Berlin um.",
    "Eine Arbeitserlaubnis liegt vor.",
  ];
  for (const claim of claims) assert.match(written(claim).join("\n"), /logistics belong to the built paragraph/, claim);
  // Work that merely mentions hours or full-time says nothing about the user's own availability.
  for (const story of [
    "My tool saves the dispatchers 5 hours a week.",
    "Your full-time team builds the pipelines I want to work on.",
    "Within the time I have, I would take one pipeline from first version to handover.",
  ]) assert.deepEqual(written(story), [], story);
});
