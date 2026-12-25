// What each module lacks before it can be used alone: Search needs only a saved search, whatever
// else is missing. Driven through the `modules` command over a user data directory.

import assert from "node:assert/strict";
import { test } from "node:test";

import { seedApprovedBase } from "./approved-base.ts";
import { startCore, type Kit } from "./core-kit.ts";

interface State {
  module: string;
  ready: boolean;
  lacks: { what: string; fix: string }[];
}

async function modules(kit: Kit): Promise<Record<string, State>> {
  const answer = await kit.http.give("modules", {});
  assert.equal(answer.refused, null);
  return Object.fromEntries((answer.data as { modules: State[] }).modules.map((m) => [m.module, m]));
}

const lacks = (s: State | undefined): string => s!.lacks.map((l) => l.what).join("\n");

/** No agent program, no writer and no mailbox on this machine. */
const BARE = { AUTOPILOT_CLAUDE_COMMAND: "/nowhere/claude", AUTOPILOT_MODEL_API: "", AUTOPILOT_MODEL_MODELS: "" };

test("with no model, no agent and no base CV, Search is ready and the others say what they lack", async (t) => {
  const kit = await startCore(t, { env: BARE });
  await kit.http.give("check_health", {});
  const { search, tailor, apply } = await modules(kit);
  assert.deepEqual(search, { module: "search", ready: true, lacks: [] });
  assert.equal(tailor!.ready, false);
  assert.match(lacks(tailor), /base CV/);
  assert.match(lacks(tailor), /writer/i);
  assert.equal(apply!.ready, false);
  assert.match(lacks(apply), /model/i);
  assert.doesNotMatch(lacks(apply), /base CV/, "an uploaded CV will do");
  for (const m of [tailor!, apply!]) assert.ok(m.lacks.every((l) => l.fix.length > 0), "each says what to do");
});

test("an approved base CV is no longer missing", async (t) => {
  const kit = await startCore(t, { seed: seedApprovedBase });
  assert.doesNotMatch(lacks((await modules(kit))["tailor"]), /base CV/);
});

test("without a profile no module is ready, and each says so", async (t) => {
  const kit = await startCore(t, { facts: false });
  const { search, tailor, apply } = await modules(kit);
  assert.match(lacks(search), /saved search/, "a search is all it needs of one");
  assert.match(lacks(tailor), /profile/i);
  assert.match(lacks(apply), /profile/i);
});

test("a profile whose searches are all off leaves Search with nothing to look for", async (t) => {
  const kit = await startCore(t);
  const { version, profile } = (await kit.http.give("get_profile", {})).data as { version: number; profile: { searches: object[] } };
  await kit.http.give("save_profile", { profile: { ...profile, searches: profile.searches.map((s) => ({ ...s, enabled: false })) }, based_on: version });
  assert.match(lacks((await modules(kit))["search"]), /saved search/);
});
