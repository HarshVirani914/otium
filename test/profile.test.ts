// The profile: what importing an earlier setup keeps, what a model is shown of it, and how a
// version is saved.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

import { openCoreDatabase, transaction } from "../src/core/db.ts";
import type { Story } from "../src/core/old-stories.ts";
import { importOld } from "../src/profile/import-old.ts";
import { profileShape, profileText } from "../src/profile/profile.ts";
import { keptProfile, saveProfile } from "../src/profile/store.ts";

/** A story as a test writes it, with the parts it leaves out empty. */
const story = (told: any): Story => ({ ...told, facts: told.facts.map((f: any) => ({ tools: [], qualifiers: [], ...f })) });
const stories = ["northwind", "price-watch", "ticket-triage"].map((id) => story(parse(readFileSync(new URL(`./fixtures/old-stories/${id}.yml`, import.meta.url), "utf8"))));
const imported = importOld(readFileSync(new URL("./fixtures/old-profile.yml", import.meta.url), "utf8"), stories);

test("a job's story becomes what the user did there", () => {
  assert.equal(imported.experience[0]!.title, "Working Student Software Development");
  assert.match(imported.experience[0]!.what, /reads delivery notes and fills the shipment form/);
});

test("a story no job names becomes a project with its dates and tools", () => {
  assert.equal(imported.projects.length, 2);
  const watch = imported.projects[0]!;
  assert.deepEqual([watch.title, watch.start, watch.end], ["Side project", "2024-05", "2024-08"]);
  assert.deepEqual(watch.skills, ["React", "TypeScript", "Next.js"]);
  assert.match(watch.what, /About 30 friends used the app\./);
});

test("a job may point at its story by the file's path", () => {
  const one = story({ id: "acme", kind: "job", for_whom: "Acme", dates: "2025", role: "", team: "alone", facts: [{ id: "a", says: "Built a parser.", kind: "action" }] });
  const made = importOld('experience: [{ id: acme_dev, title: Dev, company: Acme, story: "stories/acme.yml" }]', [one]);
  assert.equal(made.experience[0]!.what, "Built a parser.");
  assert.equal(made.projects.length, 0);
});

test("a qualifier the sentence does not say is written after it", () => {
  const one = story({ id: "x", kind: "project", for_whom: "X", dates: "2025", role: "", team: "alone", facts: [{ id: "a", says: "Built a parser.", kind: "action", qualifiers: ["in testing"] }] });
  assert.equal(importOld("{}", [one]).projects[0]!.what, "Built a parser (in testing).");
});

test("no model reads the form details", () => {
  const shown = profileText(imported);
  assert.match(shown, /Alex Muster/);
  assert.doesNotMatch(shown, /Musterstraße/);
});

test("the thesis is research, a degree's coursework stays with the degree, neither is a project", () => {
  const study = (id: string, forWhom: string) => story({ id, kind: "study", for_whom: forWhom, dates: "Winter semester 2025/26", role: "", team: "alone", facts: [{ id: "a", says: `Did ${id}.`, kind: "action" }] });
  const made = importOld('education: [{ degree: "M.Sc. AI", institution: Hof }]\nthesis: { title: Agents }\nresearch: [{ topic: A paper, summary: About models }]', [study("thesis", "M.Sc. AI, supervisor"), study("coursework", "M.Sc. AI, Hof"), study("robot", "Robotics course")]);
  assert.deepEqual(made.research.map((r) => [r.title, r.what]), [["Thesis: Agents", "Did thesis."], ["A paper", "About models"]]);
  assert.equal(made.education[0]!.what, "Did coursework.");
  assert.deepEqual(made.projects.map((p) => [p.title, p.start, p.end]), [["Robotics course", "Winter semester 2025/26", "Winter semester 2025/26"]]);
});

test("free-text dates keep only the months they name", () => {
  const dated = (dates: string) => {
    const [p] = importOld("{}", [story({ id: "x", kind: "project", for_whom: "X", dates, role: "", team: "alone", facts: [{ id: "a", says: "Did it.", kind: "action" }] })]).projects;
    return [p!.start, p!.end];
  };
  assert.deepEqual(dated("2026-06 to 2026-07 (~6 weeks)"), ["2026-06", "2026-07"]);
  assert.deepEqual(dated("Built Nov 2025 - Jul 2026; I still maintain it"), ["2025-11", ""]);
  assert.deepEqual(dated("Not needed on the CV; brief says ~2-3 months"), ["", ""]);
});

test("an empty profile is a profile", () => {
  assert.equal(profileShape.parse({}).about.name, "");
  assert.equal(typeof profileText(profileShape.parse({})), "string");
});

test("each save is a new version, and a save from an old one is refused", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "otium-profile-"));
  const db = openCoreDatabase(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const save = (basedOn: number) => transaction(db, () => saveProfile({ db, who: "cli", reason: "", at: new Date().toISOString() }, imported, basedOn));
  assert.equal(keptProfile(db), null);
  assert.equal(save(0), 1);
  assert.equal(save(1), 2);
  assert.throws(() => save(1), /changed since you opened it/);
  assert.deepEqual(keptProfile(db)!.profile, imported);
});
