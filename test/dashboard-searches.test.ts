// The Saved searches page: what it says of a count and of a source, and that what is searched for,
// what rules a job out and where Otium looks is set there and in no other place.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DEFINITIONS } from "../src/settings/definitions.ts";
import { clock } from "../web/src/lib/clock.ts";
import { countLine, leftOutLine, sourceLine, RULE_TOPICS, SOURCE_TOPICS, whyNotSaved } from "../web/src/core/search-words.ts";

const WEB = join(import.meta.dirname, "..", "web", "src");
const read = (file: string): string => readFileSync(join(WEB, file), "utf8");

test("a count is said in words, with what to do when nothing fits", () => {
  assert.equal(countLine({ open: 120, fits: 14, leftOut: [] }, true), "14 of 120 open jobs fit");
  assert.equal(countLine({ open: 120, fits: 1, leftOut: [] }, true), "1 of 120 open jobs fits");
  assert.equal(countLine({ open: 120, fits: 0, leftOut: [] }, true), "None of 120 open jobs fits");
  assert.match(countLine({ open: 120, fits: 0, leftOut: [] }, false), /title word/);
  assert.match(countLine({ open: 0, fits: 0, leftOut: [] }, true), /No jobs found yet/);
});

test("what leaves jobs out is named, the most first", () => {
  assert.equal(leftOutLine([]), "");
  assert.equal(leftOutLine([{ why: "freshness", jobs: 9 }, { why: "german", jobs: 1 }]), "Left out with a fitting title: 9 posted too long ago, 1 asking for more German.");
  assert.match(leftOutLine([{ why: "something new", jobs: 2 }]), /2 for something new/);
});

test("a source says whether it is read, how often, and what is wrong", () => {
  const source = { key: "linkedin", system: "linkedin", board: "linkedin", kind: "portal" as const, state: "on" as const, why: null, lastReadAt: null, postings: null, nextReadAt: "2026-12-25T18:00:00Z", failures: 0, error: null, foundBy: null, removable: false };
  const hours = { portal: 24, agency_search: 6, company_board: 24 };
  assert.equal(sourceLine([source], hours, true), "Read every 24 hours");
  assert.equal(sourceLine([source], hours, false), "Read when you press Search now");
  assert.equal(sourceLine([{ ...source, nextReadAt: null }], hours, true), "Read while Autopilot is on, or when you press Search now");
  assert.equal(sourceLine([{ ...source, state: "off" }], hours, true), "Off");
  assert.equal(sourceLine([{ ...source, state: "paused", why: "It asked for a login." }], hours, true), "It asked for a login.");
  assert.equal(sourceLine([{ ...source, error: "timed out" }], hours, true), "Last read failed: timed out");
  const boards = ["a", "b", "c"].map((board) => ({ ...source, key: board, system: "greenhouse", board, kind: "company_board" as const, postings: 5 }));
  assert.equal(sourceLine(boards, hours, true), "3 companies, read every 24 hours");
  assert.equal(sourceLine([boards[0]!, { ...boards[1]!, state: "off" }, { ...boards[2]!, error: "gone" }], hours, true), "2 of 3 companies, read every 24 hours. 1 could not be read");
});

test("search and source settings are on this page and nowhere else", () => {
  const SEARCH_TOPICS = [...RULE_TOPICS, ...SOURCE_TOPICS];
  const page = read("pages/searches.tsx");
  for (const part of ["Rules", "Sources"]) assert.match(page, new RegExp(`<${part}\\b`));
  assert.match(read("core/search-rules.tsx"), /topics=\{RULE_TOPICS\}/);
  assert.match(read("core/sources.tsx"), /topics=\{SOURCE_TOPICS\}/);
  const mine = DEFINITIONS.filter((d) => d.key.startsWith("search.") || d.key.startsWith("companies.")).map((d) => d.topic);
  assert.deepEqual([...new Set(mine)].filter((topic) => !SEARCH_TOPICS.includes(topic)), []);
  const elsewhere = globSync("**/*.tsx", { cwd: WEB });
  for (const topic of SEARCH_TOPICS) for (const file of elsewhere) assert.ok(!read(file).includes(`"${topic}"`), `${topic} in ${file}`);
});

test("a search without a name is not saved, and the page says so in plain words", () => {
  assert.equal(whyNotSaved([{ name: "Data jobs" }, { name: " " }]), "Give the new search a name, then save.");
  assert.equal(whyNotSaved([{ name: "Data jobs" }]), null);
  assert.equal(whyNotSaved([]), null);
});

test("a time says its day, and its date once a weekday could mean two days", () => {
  const now = new Date(2026, 11, 25, 12, 0);
  const at = (day: number): string => clock(new Date(2026, 11, day, 9, 5).toISOString(), now);
  assert.doesNotMatch(at(25), /Fri|Dec/);
  assert.match(at(21), /Mon/);
  assert.match(at(14), /14/);
  assert.doesNotMatch(at(14), /Mon/);
  assert.match(at(18), /18/);
  assert.equal(clock(null), "");
});
