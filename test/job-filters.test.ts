// The Jobs page's address: every filter is in it, so that a search can be reopened, shared with
// oneself and undone with Back. Covers that an address gives back the filters it was made from,
// and that one typed or cut wrongly still opens the page.

import assert from "node:assert/strict";
import { test } from "node:test";

import { addressOf, changed, filterCount, viewOf } from "../web/src/core/job-filters.ts";
import { routeFromHash } from "../web/src/routes.ts";

const EVERY = {
  text: "KI & Python, 100%",
  search: "ai-engineer",
  sources: ["greenhouse", "linkedin"],
  company: "Müller + Söhne",
  place: "München",
  work_modes: ["remote", "hybrid"],
  kinds: ["full-time"],
  levels: ["junior", "mid"],
  posted_within_days: 7,
  languages: ["en"],
  german_max: "B1",
  salary: { from: 60000, period: "year" },
  applied: false,
  hidden: true,
  include_unknown: ["salary", "levels"],
};

test("an address gives back every filter, the page and the open job", () => {
  const view = { filters: EVERY, page: 3, job: "found-12" };
  assert.deepEqual(viewOf(addressOf(view)), view);
  assert.equal(routeFromHash(addressOf(view)).view, "jobs");
});

test("with nothing filtered the address is the page's own", () => {
  assert.equal(addressOf({ filters: {}, page: 1, job: null }), "#jobs");
  assert.deepEqual(viewOf("#jobs"), { filters: {}, page: 1, job: null });
});

test("an address that was cut or typed wrongly opens without the part that says nothing", () => {
  assert.deepEqual(viewOf("#jobs?posted_within_days=soon&salary=lots&kinds=&page=-2&nonsense=1&place=Berlin"), { filters: { place: "Berlin" }, page: 1, job: null });
});

test("changing a filter goes back to the first page, and dropping one drops what it said of unstated facts", () => {
  const view = { filters: { levels: ["junior"], include_unknown: ["levels", "salary"], salary: { from: 1, period: "hour" } }, page: 4, job: "found-1" };
  assert.deepEqual(changed(view, { levels: [] }), { filters: { include_unknown: ["salary"], salary: { from: 1, period: "hour" } }, page: 1, job: null });
  assert.deepEqual(changed(view, { place: "Berlin" }).filters, { ...view.filters, place: "Berlin" });
});

test("the filters that are on are counted, each once", () => {
  assert.equal(filterCount({ place: "Berlin", kinds: ["full-time", "contract"], include_unknown: ["levels"] }), 2);
});
