// A CV whose summary and bullets the writer wrote, driven through the CV commands on a copy of
// examples/user-data: what check-truth passes, and what it rejects when a title, date,
// employer or degree no longer matches the profile.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { parse, stringify } from "yaml";

import { cvBrief, putWrittenCv } from "../src/tailoring/cv-written.ts";

const MAIN = new URL("../src/cv/main.ts", import.meta.url).pathname;
const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;
const FOLDER = "ExampleCorp_WerkstudentAI";
const SUMMARY = "Computer science student who built a tool that reads delivery notes for a freight forwarder.";

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-written-cv-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(EXAMPLE, dir, { recursive: true });
  // The CV builder still reads its own YAML profile (until the base CVs replace it); a user's data folder no longer holds one.
  copyFileSync(new URL("./fixtures/old-profile.yml", import.meta.url).pathname, join(dir, "profile", "personal_profile.yml"));
  const cv = (...args: string[]) => spawnSync(process.execPath, [MAIN, ...args], { env: { ...process.env, AUTOPILOT_DATA: dir }, encoding: "utf8", timeout: 120_000 });
  const app = `applications/${FOLDER}`;
  const selected = cv("select", app);
  assert.equal(selected.status, 0, selected.stderr);
  const brief = cvBrief(dir, FOLDER, ["northwind", "price-watch", "ticket-triage"]);
  putWrittenCv(dir, FOLDER, {
    summary: { text: SUMMARY, facts: ["northwind/delivery-note-tool"] },
    sections: brief.sections.map((s) => ({ story: s.story, bullets: [{ text: `Reworded work on ${s.story}.`, facts: [`${s.story}/a-fact`] }] })),
  });
  const file = join(dir, app, "cv.content.yml");
  const content = (): any => parse(readFileSync(file, "utf8"));
  const original = content();
  /** check-truth's errors after `change` to the written CV. */
  const errors = (change: (doc: any) => void = () => {}): string => {
    const doc = structuredClone(original);
    change(doc);
    writeFileSync(file, stringify(doc));
    return (JSON.parse(cv("check-truth", app, "--json").stdout) as { errors: string[] }).errors.join("\n");
  };
  return { brief, content, errors };
}

test("a written CV passes: its own summary and bullets, headings as the profile gives them", (t) => {
  const { brief, content, errors } = setup(t);
  assert.ok(brief.sections.some((s) => s.story === "northwind"));
  const doc = content();
  assert.equal(doc.meta.written, true);
  assert.equal(doc.summary.text, SUMMARY);
  const job = doc.experience.find((e: any) => e.ref === "northwind_dev");
  assert.deepEqual(
    [job.title, job.company, job.start_date, job.end_date, job.bullets],
    ["Working Student Software Development", "Northwind Logistics GmbH", "2025-11", null, [{ text: "Reworded work on northwind.", facts: ["northwind/a-fact"] }]],
  );
  assert.deepEqual(doc.education.map((e: any) => e.degree), ["M.Sc. Computer Science", "B.Sc. Computer Science"]);
  assert.equal(errors(), "");
});

test("a changed title, date, employer or degree fails the check", (t) => {
  const { errors } = setup(t);
  const changes: [(doc: any) => void, RegExp][] = [
    [(d) => (d.experience[0].title = "Senior Software Engineer"), /the title is "Senior Software Engineer"/],
    [(d) => (d.experience[0].company = "Southwind AG"), /the employer is "Southwind AG"/],
    [(d) => (d.experience[0].start_date = "2024-11"), /the start date is "2024-11"/],
    [(d) => (d.experience[0].end_date = "2026-11"), /the end date is "2026-11"/],
    [(d) => (d.education[0].degree = "Ph.D. Computer Science"), /the degree is "Ph\.D\. Computer Science"/],
    [(d) => (d.education[0].institution = "Another University"), /the school is "Another University"/],
    [(d) => (d.education[1].end_date = "2024-03"), /the end date is "2024-03"/],
    [(d) => d.education.pop(), /degrees are not those of the profile/],
    [(d) => (d.projects[0].period = "2020 - 2026"), /dates come from the profile/],
  ];
  for (const [change, said] of changes) assert.match(errors(change), said);
});

test("written text needs the facts it rests on, and never says logistics or calls a student full-time", (t) => {
  const { errors } = setup(t);
  assert.match(errors((d) => (d.experience[0].bullets[0].facts = [])), /names no fact/);
  assert.match(errors((d) => (d.summary.text = "Full-time software developer.")), /calls a student full-time/);
  assert.match(errors((d) => (d.experience[0].bullets[0].text = "Worked in Vollzeit on the tool.")), /calls a student full-time/);
  assert.match(errors((d) => (d.summary.text = "I can start in two weeks.")), /states the start date/);
  // A CV that is not marked as written is still held to the library.
  assert.match(errors((d) => delete d.meta.written), /free text/);
});
