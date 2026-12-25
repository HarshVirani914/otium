// What the Profile page says and holds: when an entry ran, the skills by how often they are asked for,
// that every field of the profile can be edited there, and that a password is fetched in one place,
// only when the user asks for it.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { profileShape } from "../src/profile/profile.ts";
import { askedLine, byDemand, datesOf, numberTyped } from "../web/src/core/profile-words.ts";

const WEB = join(import.meta.dirname, "..", "web", "src");
const read = (file: string): string => readFileSync(join(WEB, file), "utf8");
const holding = (words: RegExp): string[] => globSync("**/*.{ts,tsx}", { cwd: WEB }).filter((f) => words.test(read(f))).sort();

test("an entry says when it ran, and one without dates says so", () => {
  assert.equal(datesOf({ start: "2025-11", end: "" }), "Since November 2025");
  assert.equal(datesOf({ start: "2024-05", end: "2024-08" }), "May 2024 to August 2024");
  assert.equal(datesOf({ start: "", end: "" }), "No dates yet");
});

test("skills are shown by how many jobs ask for them, and keep the user's order otherwise", () => {
  const counted = { jobs: 12, skills: [{ skill: "Go", jobs: 0 }, { skill: "Python", jobs: 9 }, { skill: "Rust", jobs: 0 }, { skill: "Docker", jobs: 4 }] };
  assert.deepEqual(byDemand(["Go", "Python", "New", "Rust", "Docker"], counted), ["Python", "Docker", "Go", "New", "Rust"]);
  assert.deepEqual(byDemand(["Go", "Python"], null), ["Go", "Python"]);
});

test("what the numbers mean is said, also when there are none", () => {
  assert.match(askedLine({ jobs: 12, skills: [] }), /12 jobs found this week/);
  assert.match(askedLine({ jobs: 1, skills: [] }), /one job found this week/);
  assert.match(askedLine({ jobs: 0, skills: [] }), /No job found this week fits/);
  assert.equal(askedLine(null), "");
});

test("a number is taken as typed only when it is one, and an empty field is no answer", () => {
  assert.deepEqual(["14", " 0 ", "", "two", "1.5", "-3"].map(numberTyped), [14, 0, null, undefined, undefined, undefined]);
});

test("every field of the profile can be edited, the saved searches on a page of their own", () => {
  const page = read("pages/profile.tsx") + read("pages/searches.tsx");
  assert.doesNotMatch(read("pages/profile.tsx"), /searches/i);
  // Names no user sees, and the reasons for refusing a role type, which only setting up asks for.
  // `salary` is one line for every role that nothing reads: forms are given `salaryByRole`.
  const kept = new Set(["id", "story", "excludedRoleTypes", "filters", "salary"]);
  const shape = (s: any): any => (s?.def?.innerType ? shape(s.def.innerType) : s?.def?.type === "array" ? shape(s.def.element) : s);
  const names = Object.entries(profileShape.shape).flatMap(([part, s]) => [part, ...Object.keys(shape(s)?.shape ?? {})]);
  assert.ok(names.length > 60, "the walk sees the fields inside each part");
  assert.deepEqual([...new Set(names)].filter((n) => !kept.has(n) && !new RegExp(`\\b${n}\\b`).test(page)), []);
});

test("mailbox, portal accounts and answers are on the Profile page and not in Settings", () => {
  const settings = read("pages/settings.tsx");
  assert.doesNotMatch(settings, /from "@\/core\/(mailbox|accounts|answers)"/);
  for (const part of ["mailbox", "accounts", "answers"]) assert.deepEqual(holding(new RegExp(`from "@/core/${part}"`)), ["App.tsx"], part);
});

test("a password is fetched in one place, which nothing calls by itself", () => {
  assert.deepEqual(holding(/vaultLogin\(|fixedLogin\(/), ["core/passwords.ts"]);
  const effects = [...read("core/passwords.ts").matchAll(/useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[/g)].map((m) => m[1]!);
  assert.equal(effects.length, 1);
  assert.doesNotMatch(effects[0]!, /fetchOne|show\(|copy\(/);
  for (const file of holding(/usePasswords/)) assert.doesNotMatch(read(file), /useEffect\([^]*?(?:show|copy)\(/, file);
});
