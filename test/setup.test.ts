// The guided setup on a first start: which steps the chosen parts need, that what a step lacks is
// what the modules say, and that leaving and coming back continues where it stopped. Driven through
// the commands over an empty user data directory.

import assert from "node:assert/strict";
import { test } from "node:test";

import { Settings } from "../src/settings/store.ts";
import { seedApprovedBase } from "./approved-base.ts";
import { startCore, type Kit } from "./core-kit.ts";

interface Lack { what: string; fix: string; step: string | null }
interface Setup { needed: boolean; at: string; later: string[]; steps: { step: string; lacks: Lack[] }[]; other: Lack[] }

const NEW = { facts: false, documents: false, env: { AUTOPILOT_CLAUDE_COMMAND: "/nowhere/claude", AUTOPILOT_MODEL_API: "", AUTOPILOT_MODEL_MODELS: "" } };

async function setup(kit: Kit): Promise<Setup> {
  const { refused, data } = await kit.http.give("get_setup");
  assert.equal(refused, null);
  return data as Setup;
}
const names = (s: Setup): string[] => s.steps.map(({ step }) => step);
const lacksOf = (s: Setup, step: string): string => s.steps.find((x) => x.step === step)!.lacks.map((l) => l.what).join("\n");

/** Chooses parts the way the first screen does, by their settings. */
function choose(kit: Kit, parts: Record<"search" | "tailor" | "apply", boolean>): void {
  const settings = Settings.open(kit.data);
  try {
    settings.apply({ set: Object.fromEntries(Object.entries(parts).map(([p, on]) => [`pipeline.parts.${p}`, on])) }, "dashboard");
  } finally {
    settings.close();
  }
}

test("a first start asks for the setup, with the steps all three parts need", async (t) => {
  const kit = await startCore(t, NEW);
  const s = await setup(kit);
  assert.equal(s.needed, true);
  assert.equal(s.at, "choose");
  assert.deepEqual(names(s), ["look", "writer", "cv", "base", "answers", "mail", "browser"]);
  assert.match(lacksOf(s, "look"), /saved search/);
  assert.match(lacksOf(s, "cv"), /profile/i);
  assert.match(lacksOf(s, "base"), /base CV/);
  assert.match(lacksOf(s, "answers"), /answers/i);
  assert.match(lacksOf(s, "browser"), /agent/i);
});

test("finding jobs alone needs one saved search and nothing else", async (t) => {
  const kit = await startCore(t, NEW);
  await kit.http.give("check_health", {});
  choose(kit, { search: true, tailor: false, apply: false });
  assert.deepEqual(names(await setup(kit)), ["look"]);
  const { profile } = (await kit.http.give("get_profile")).data as { profile: object };
  const search = { name: "Data engineer", queries: ["Data Engineer"], keywords: ["data engineer"], places: ["Hamburg"] };
  assert.equal((await kit.http.give("save_profile", { profile: { ...profile, searches: [search] }, based_on: 0 })).refused, null);
  const s = await setup(kit);
  assert.deepEqual(s.steps, [{ step: "look", lacks: [] }]);
  assert.deepEqual(s.other, []);
});

test("a saved search alone is no profile to write a CV from", async (t) => {
  const kit = await startCore(t, NEW);
  const { profile } = (await kit.http.give("get_profile")).data as { profile: object };
  await kit.http.give("save_profile", { profile: { ...profile, searches: [{ name: "Any", queries: ["Cook"], keywords: ["cook"] }] }, based_on: 0 });
  assert.match(lacksOf(await setup(kit), "cv"), /work, projects or studies/);
});

test("what a step lacks is what the modules say, and each lack has its place", async (t) => {
  const kit = await startCore(t, NEW);
  await kit.http.give("check_health", {});
  const s = await setup(kit);
  const { modules } = (await kit.http.give("modules")).data as { modules: { lacks: Lack[] }[] };
  const said = new Set(modules.flatMap((m) => m.lacks.map((l) => JSON.stringify(l))));
  assert.deepEqual(new Set([...s.steps.flatMap((x) => x.lacks), ...s.other].map((l) => JSON.stringify(l))), said);
  assert.ok(s.steps.every(({ step, lacks }) => lacks.every((l) => l.step === step)));
  assert.match(lacksOf(s, "writer"), /writer model/);
});

test("leaving and coming back continues where it stopped, until it is finished", async (t) => {
  const kit = await startCore(t, NEW);
  assert.equal((await kit.http.give("set_setup", { at: "cv", later: ["look"] })).refused, null);
  let s = await setup(kit);
  assert.deepEqual([s.needed, s.at, s.later], [true, "cv", ["look"]]);
  // A step that went with its part leaves the place to the first screen.
  choose(kit, { search: true, tailor: false, apply: false });
  assert.equal((await setup(kit)).at, "choose");
  choose(kit, { search: true, tailor: true, apply: true });
  await kit.http.give("set_setup", { finished: true });
  s = await setup(kit);
  assert.deepEqual([s.needed, s.at, s.later], [false, "choose", ["look"]]);
});

test("someone with a profile is not asked, but may go through it", async (t) => {
  const kit = await startCore(t, { seed: seedApprovedBase });
  const s = await setup(kit);
  assert.equal(s.needed, false);
  assert.equal(lacksOf(s, "look") + lacksOf(s, "cv") + lacksOf(s, "base"), "");
});
