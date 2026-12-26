// What the CVs page says: the headline, where each base CV stands and since when, when a job ran,
// how much of a posting a base CV covers, and that the writer's and the judge's models are chosen
// on that page only.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { coverageOf, detailOf, firstOpen, germanLines, germanSaid, groupsToSave, headlineOf, periodOf, skillGroupsOf, wordOf, type Listed } from "../web/src/core/cv-words.ts";

const NOW = new Date(2026, 11, 25, 15, 0);
const at = (day: number, hour = 9): string => new Date(2026, 11, day, hour, 5).toISOString();

const base = (changes: Partial<Listed> = {}): Listed => ({ id: "ai", family: "AI engineer", latest_version: 1, latest_status: "approved", approved_version: 1, at: at(3), approved_at: at(4), ...changes });
const draft = (changes: Partial<Listed> = {}): Listed => base({ id: "data", family: "Data engineer", latest_status: "draft", approved_version: null, at: at(25, 9), approved_at: null, ...changes });
const newer = base({ id: "web", family: "Web", latest_version: 2, latest_status: "draft", approved_version: 1, at: at(24) });
const retired = base({ id: "old", family: "Old", latest_status: "retired", approved_version: null, approved_at: null });

test("the headline says what waits for the user, and what stops Otium from writing", () => {
  assert.deepEqual(headlineOf([]), { title: "No base CV yet", text: "Otium writes every CV from one you have approved, so it cannot write any yet." });
  assert.deepEqual(headlineOf([draft()]), { title: "One base CV waits for your yes", text: "Otium cannot write a CV until you approve one." });
  assert.equal(headlineOf([base(), draft(), newer]).title, "Two base CVs wait for your yes");
  assert.match(headlineOf([base(), draft()]).text, /picks one/);
  assert.equal(headlineOf([base()]).title, "Your base CV is ready");
  assert.equal(headlineOf([base(), base({ id: "b" }), retired]).title, "Your two base CVs are ready");
  assert.equal(headlineOf([retired]).title, "No base CV is in use");
});

test("each base CV has a word for where it stands, and says since when", () => {
  assert.deepEqual([base(), draft(), newer, retired].map(wordOf), ["Approved", "Read it first", "New draft", "Not in use"]);
  assert.deepEqual([base(), draft(), newer, retired].map((b) => detailOf(b, NOW)), ["Approved 4 Dec", "Drafted today 09:05", "Drafted yesterday, the approved one stays in use", "Otium writes nothing from it"]);
});

test("the page opens on what waits for the user, else on the first one in use", () => {
  assert.equal(firstOpen([retired, base(), draft()])?.id, "data");
  assert.equal(firstOpen([retired, base()])?.id, "ai");
  assert.equal(firstOpen([retired])?.id, "old");
  assert.equal(firstOpen([]), undefined);
});

test("when a job ran is said in words, and what is not a month stays as it was written", () => {
  assert.deepEqual([["2025-11", ""], ["2024-01", "2024-06"], ["2024-03", "2024-03"], ["", "2023"], ["summer 2022", "2023-02"], ["", ""]].map(([a, b]) => periodOf(a!, b!)), ["Since November 2025", "January 2024 to June 2024", "March 2024", "Until 2023", "summer 2022 to February 2023", ""]);
});

test("coverage names the base CV and what it lacks, and never guesses without one", () => {
  const covered = { base: { id: "ai", family: "AI engineer", version: 1 }, asked: ["Python", "Kafka", "Docker"], found: ["Python", "Docker"] };
  assert.deepEqual(coverageOf(covered), { said: "Your base CV AI engineer has 2 of the 3 keywords of this posting.", lacking: ["Kafka"] });
  assert.deepEqual(coverageOf({ ...covered, asked: ["Python"], found: ["Python"] }), { said: "Your base CV AI engineer has the one keyword of this posting.", lacking: [] });
  assert.deepEqual(coverageOf({ ...covered, found: covered.asked }), { said: "Your base CV AI engineer has all 3 keywords of this posting.", lacking: [] });
  assert.deepEqual(coverageOf({ ...covered, asked: [], found: [] }), { said: "Otium found no skill or tool named in this posting.", lacking: [] });
  assert.equal(coverageOf({ base: null, asked: [], found: [] }), null);
});

test("the models that write and check are chosen on the CVs page and, on a first start, in the setup", () => {
  const web = join(import.meta.dirname, "..", "web", "src");
  const holding = (words: RegExp): string[] => globSync("**/*.{ts,tsx}", { cwd: web }).filter((f) => words.test(readFileSync(join(web, f), "utf8"))).sort();
  assert.deepEqual(holding(/models\.(writer|judge)\b|"Tailoring"/), ["core/setup-words.ts", "pages/who-writes.tsx", "setup/writer.tsx"]);
});

test("skills are shown under their groups, and those in none are not lost", () => {
  const groups = [{ name: "Languages", skills: ["Python"] }];
  assert.deepEqual(skillGroupsOf({ skills: ["python", "Docker"], skill_groups: groups }), [...groups, { name: "Other", skills: ["Docker"] }]);
  assert.deepEqual(skillGroupsOf({ skills: ["Python"], skill_groups: groups }), groups);
  assert.deepEqual(skillGroupsOf({ skills: ["Python"], skill_groups: [] }), [{ name: "Skills", skills: ["Python"] }]);
  assert.deepEqual(skillGroupsOf({ skills: [], skill_groups: [] }), []);
});

test("an emptied group is left out when saving, and one without a name is asked about", () => {
  assert.deepEqual(groupsToSave([{ name: " Backend ", skills: ["FastAPI"] }, { name: "Cloud", skills: [] }, { name: "", skills: [] }]), { groups: [{ name: "Backend", skills: ["FastAPI"] }], problem: null });
  assert.match(groupsToSave([{ name: " ", skills: ["Docker"] }]).problem ?? "", /name/);
});

test("the page says what a German posting gets, and offers to write only what is missing", () => {
  const cv = (german: number, missing: string[]) => ({ content: { german: Array.from({ length: german }, (_, i) => ({ text: `t${i}`, german: `d${i}` })) }, german_missing: missing });
  assert.match(germanSaid(cv(0, ["a", "b"])).said, /in English/);
  assert.equal(germanSaid(cv(0, ["a", "b"])).action, "Write it in German too");
  assert.deepEqual(germanSaid(cv(2, ["a"])), { said: "One line has no German yet, so jobs posted in German get this CV in English.", action: "Write that line in German" });
  assert.deepEqual(germanSaid(cv(2, [])), { said: "Jobs posted in German get this CV in German.", action: null });
  assert.deepEqual(germanLines(cv(1, ["a"])), [{ text: "a", german: "" }, { text: "t0", german: "d0" }]);
});

test("the German page says its months and periods in German", () => {
  assert.equal(periodOf("2025-03", "", "de"), "Seit März 2025");
  assert.equal(periodOf("2024-07", "2025-03", "de"), "Juli 2024 bis März 2025");
});
