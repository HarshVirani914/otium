// The dashboard's sky header: which sky an hour has, where the sun stands, which of the day's
// applications are marked, and what the headline says for each way Autopilot can stand.

import assert from "node:assert/strict";
import { test } from "node:test";

import { headlineOf, isDark, marksOf, skyOf, sunOf, type Standing } from "../web/src/sky/day.ts";

test("every hour has a sky, and it is dark from the evening on", () => {
  assert.deepEqual([5, 8.4, 11, 15.2, 17.5, 19, 21, 23.9, 0, 4.9].map(skyOf), ["morning", "morning", "afternoon", "afternoon", "evening", "evening", "night", "night", "night", "night"]);
  assert.deepEqual([8, 14, 19, 2].map((h) => isDark(skyOf(h))), [false, false, true, true]);
});

test("the sun crosses from left to right without a jump, rises and sinks, and the moon stands still", () => {
  const [early, noon, late] = [sunOf(7), sunOf(13), sunOf(19)];
  assert.ok(early.x < noon.x && noon.x < late.x);
  assert.ok(noon.y > early.y && noon.y > late.y);
  assert.deepEqual(sunOf(23), sunOf(2));
  assert.deepEqual([sunOf(23).moon, noon.moon], [true, false]);
  for (let h = 0; h < 24; h += 0.25) assert.ok(sunOf(h).x >= 0 && sunOf(h).x <= 100, `${h}`);
  for (let h = 5; h < 20.5; h += 0.25) assert.ok(Math.abs(sunOf(h + 0.25).y - sunOf(h).y) < 16, `${h}`);
});

test("only the applications of this day are marked, along its hours and never outside the header", () => {
  const now = new Date(2026, 11, 24, 15, 0);
  const at = (day: number, hour: number): string => new Date(2026, 11, day, hour).toISOString();
  const marks = marksOf([at(23, 18), at(24, 13), at(24, 9), at(24, 1)], now);
  assert.equal(marks.length, 3);
  assert.equal(marks[2], 50);
  assert.ok(marks[0]! >= 0 && marks[0]! < marks[1]! && marks[1]! < marks[2]!);
});

const ON: Standing = { on: true, practice: false, now: false, waits: null, daily: { limit: 15, used: 9 } };
const said = (a: Standing | null, sent = 9, waiting = 0, unreachable = false) => headlineOf({ autopilot: a, sentToday: sent, waiting, unreachable });

test("the headline says how many went out and how many can still go", () => {
  assert.equal(said(ON).title, "9 applications out, 6 to go today");
  assert.equal(said(ON, 1).title, "1 application out, 6 to go today");
  assert.equal(said({ ...ON, daily: { limit: 15, used: 0 } }, 0).title, "Up to 15 applications today");
  assert.equal(said({ ...ON, daily: { limit: 15, used: 15 } }, 15).title, "All 15 are out");
  // Yesterday evening's still use places of the last 24 hours.
  assert.equal(said({ ...ON, daily: { limit: 15, used: 15 } }, 4).title, "4 applications out, no more for now");
});

test("off, practising, waiting and not answering never read as if applications went out", () => {
  const off = said({ ...ON, on: false }, 0);
  assert.equal(off.title, "Nothing goes out by itself");
  assert.match(off.text, /Autopilot is off/);
  assert.equal(said({ ...ON, on: false }, 2).title, "2 applications out today");
  const practice = said({ ...ON, practice: true }, 0);
  assert.equal(practice.title, "Practising, nothing is sent");
  assert.equal(said({ ...ON, waits: "Saturday is switched off for Autopilot." }, 0).title, "Autopilot is waiting");
  assert.equal(said({ ...ON, waits: "Saturday is switched off for Autopilot." }, 0).text, "Saturday is switched off for Autopilot.");
  assert.equal(said({ ...ON, on: false, now: true }, 0).title, "Up to 6 applications today");
  assert.equal(said(ON, 9, 0, true).title, "Otium is not answering");
  assert.equal(said(null).title, "");
});

test("a time inside a reason is written as a clock, not as the machine wrote it", () => {
  const at = new Date(2026, 11, 25, 8, 5).toISOString();
  const { text } = said({ ...ON, waits: `15 of 15 are sent; the next can go out from ${at}.` });
  assert.match(text, /from 25 Dec,? 08:05\.$/);
});

test("jobs that need the user are counted in words, and only when there are any", () => {
  assert.deepEqual([said(ON).needs, said(ON, 9, 1).needs, said(ON, 9, 3).needs], [null, "One job needs you", "3 jobs need you"]);
  assert.equal(said(ON, 9, 3, true).needs, null);
});
