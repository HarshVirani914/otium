// The filters a board's search address carries, so a board is asked for the right postings
// instead of having its pages read and dropped. It opens no page.

import assert from "node:assert/strict";
import { test } from "node:test";

import { searchUrl, type BoardSearch } from "../src/boards/sites.ts";

const search: BoardSearch = { query: "Werkstudent KI", location: "Deutschland", postedWithinDays: 7, jobTypes: ["working-student"], levels: [] };
const params = (site: Parameters<typeof searchUrl>[0], over: Partial<typeof search> = {}) => new URL(searchUrl(site, { ...search, ...over })).searchParams;

test("each board is asked for recent postings at the user's level", () => {
  assert.equal(params("linkedin").get("f_E"), "1,2");
  assert.equal(params("xing").get("sincePeriod"), "LAST_WEEK");
  assert.equal(params("stepstone").get("ct"), "617606");
});

test("a filter that would not fit the search is left out", () => {
  assert.equal(params("xing", { postedWithinDays: 14 }).get("sincePeriod"), null);
  assert.equal(params("stepstone", { query: "Junior AI Engineer" }).get("ct"), null);
});
