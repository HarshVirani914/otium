// Going through the jobs one at a time: which job is shown, which page of the list is asked for
// next while jobs leave the list, what can be undone, and the address that keeps the place.

import assert from "node:assert/strict";
import { test } from "node:test";

import { addressOf, travelOf, viewOf } from "../web/src/core/job-filters.ts";
import { act, back, current, keyOf, nextPage, on, placeOf, start, summaryOf, take, undo, type Trip } from "../web/src/core/travel.ts";
import { routeFromHash } from "../web/src/routes.ts";

const SIZE = 50;

/** A list as the service keeps it: hidden jobs leave it, and what follows moves up. */
function list(n: number) {
  let ids = Array.from({ length: n }, (_, i) => `found-${i + 1}`);
  return {
    page: (p: number) => ({ total: ids.length, jobs: ids.slice((p - 1) * SIZE, p * SIZE).map((id) => ({ id })) }),
    hide: (id: string) => void (ids = ids.filter((i) => i !== id)),
    add: (id: string) => void (ids = [id, ...ids]),
  };
}

/** Asks for pages as the page does, until the trip wants none. */
function fill(trip: Trip<{ id: string }>, of: ReturnType<typeof list>) {
  for (let i = 0; i < 20; i++) {
    const page = nextPage(trip);
    if (page === null) return trip;
    trip = take(trip, page, of.page(page));
  }
  throw new Error("it never stops asking");
}

test("every job is shown once, over the pages of the list, whether it is hidden or left", () => {
  const jobs = list(120);
  let trip = fill(start(jobs.page(1), 1, null), jobs);
  const seen: string[] = [];
  for (let job = current(trip); job; job = current(trip)) {
    seen.push(job.id);
    if (seen.length % 3 === 0) trip = on(trip);
    else {
      jobs.hide(job.id);
      trip = act(trip, { did: "hid", job });
    }
    trip = fill(trip, jobs);
  }
  assert.deepEqual(seen, Array.from({ length: 120 }, (_, i) => `found-${i + 1}`));
});

test("a job found meanwhile shows nothing twice and does not keep it asking", () => {
  const jobs = list(60);
  let trip = start(jobs.page(1), 1, null);
  jobs.add("found-new");
  for (let i = 0; i < 48; i++) trip = on(trip);
  trip = fill(trip, jobs);
  const rest: string[] = [];
  for (let job = current(trip); job; job = current(trip)) {
    rest.push(job.id);
    trip = fill(on(trip), jobs);
  }
  assert.deepEqual(rest, Array.from({ length: 12 }, (_, i) => `found-${i + 49}`));
});

test("it starts at the job the address names, and says its place among all of them", () => {
  const jobs = list(120);
  const trip = start(jobs.page(2), 2, "found-53");
  assert.equal(current(trip)?.id, "found-53");
  assert.deepEqual(placeOf(trip), { at: 53, of: 120, page: 2 });
  assert.equal(current(start(jobs.page(2), 2, "found-999"))?.id, "found-51", "one that is not there starts the page");
  const hid = act(trip, { did: "hid", job: { id: "found-53" } });
  assert.deepEqual([placeOf(hid).at, placeOf(hid).of], [54, 120], "hiding one does not renumber the others");
});

test("undo goes back to the job, the last thing done first, and never takes back an application", () => {
  const jobs = list(5);
  let trip = start(jobs.page(1), 1, null);
  assert.equal(undo(trip), null);
  trip = act(trip, { did: "hid", job: { id: "found-1" } });
  trip = act(trip, { did: "made", job: { id: "found-2" }, made: "made-7" });
  trip = on(trip);
  const first = undo(trip)!;
  assert.deepEqual(first.act, { did: "made", job: { id: "found-2" }, made: "made-7" });
  assert.equal(current(first.trip)?.id, "found-2");
  const second = undo(first.trip)!;
  assert.deepEqual([second.act.did, current(second.trip)?.id], ["hid", "found-1"]);
  assert.equal(undo(second.trip), null);
  assert.equal(undo(act(trip, { did: "applied", job: { id: "found-4" } })), null);
});

test("going back stops at the first job, and the end sums up what was done", () => {
  const jobs = list(3);
  let trip = start(jobs.page(1), 1, null);
  assert.equal(current(back(trip))?.id, "found-1");
  trip = act(trip, { did: "hid", job: { id: "found-1" } });
  trip = act(trip, { did: "made", job: { id: "found-2" }, made: "made-1" });
  trip = on(trip);
  assert.equal(current(trip), null);
  assert.equal(summaryOf(trip), "1 CV to write, 1 hidden.");
  assert.equal(current(back(trip))?.id, "found-3");
  assert.equal(summaryOf(start(jobs.page(1), 1, null)), "You left everything as it was.");
});

test("a key does one thing, and none while typing, with another key held, or when keys are off", () => {
  const press = (key: string, more = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, typing: false, ...more });
  assert.deepEqual(["h", "C", "a", "r", "z", "ArrowRight", "ArrowLeft"].map((k) => keyOf(press(k), true)), ["hide", "make", "apply", "read", "undo", "next", "back"]);
  assert.equal(keyOf(press("Enter"), true), null);
  for (const held of ["ctrlKey", "metaKey", "altKey", "repeat", "typing"]) assert.equal(keyOf(press("h", { [held]: true }), true), null, held);
  assert.equal(keyOf(press("h"), false), null);
});

test("the address keeps the search and the job, opens again, and leads back to the list", () => {
  const view = { filters: { place: "Berlin", kinds: ["full-time"] }, page: 2, job: "found-53" };
  assert.match(travelOf(view), /^#jobs\/travel\?/);
  assert.deepEqual(viewOf(travelOf(view)), view);
  assert.deepEqual(routeFromHash(travelOf(view)), { view: "jobs", tab: "travel" });
  assert.deepEqual(routeFromHash("#jobs/travel"), { view: "jobs", tab: "travel" });
  assert.equal(travelOf({ filters: {}, page: 1, job: null }), "#jobs/travel");
  assert.deepEqual(routeFromHash(addressOf(view)), { view: "jobs", tab: "list" });
});
