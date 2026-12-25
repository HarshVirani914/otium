// How the job list writes a posting's age: in days while it is fresh, as a date after that, and
// never as posted when only the day it was found is known.

import assert from "node:assert/strict";
import { test } from "node:test";

import { agoOf } from "../web/src/core/ages.ts";

const NOW = new Date(2026, 11, 24, 9, 0);
const at = (day: number, hour = 23): string => new Date(2026, 11, day, hour).toISOString();

test("the age counts days of the calendar, not hours", () => {
  const ages = [at(24, 1), at(23), at(21), at(11), at(10)].map((postedAt) => agoOf({ postedAt, firstSeen: at(24) }, NOW));
  assert.deepEqual(ages, ["posted today", "posted yesterday", "posted 3 days ago", "posted 13 days ago", "posted 10 Dec 2026"]);
});

test("without a posting date it says when it was found, and a date ahead is today", () => {
  assert.equal(agoOf({ postedAt: null, firstSeen: at(22) }, NOW), "found 2 days ago");
  assert.equal(agoOf({ postedAt: at(26), firstSeen: at(22) }, NOW), "posted today");
});
