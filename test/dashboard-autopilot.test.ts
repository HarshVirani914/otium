// The Autopilot and Settings pages: what they say of each way of working, when switching something on
// lets applications out, which pages a switched-off part takes away, and that each setting has one home.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DEFINITIONS } from "../src/settings/definitions.ts";
import * as words from "../web/src/core/autopilot-words.ts";
import { PORTAL_CAPS } from "../web/src/core/search-words.ts";
import { homeOf, NAV, partOf } from "../web/src/routes.ts";

const WEB = join(import.meta.dirname, "..", "web", "src");
/** Offers the choice of an agent beside a job that waits for one, as a shortcut to its home. */
const CHOOSER = join("core", "agent.tsx");
const ALL = { search: true, tailor: true, apply: true };
const state = (to: Partial<words.Autopilot> = {}): words.Autopilot => ({ on: true, practice: false, answered: true, now: false, waits: null, parts: ALL, daily: { limit: 15, used: 9, sent: 9 }, sent: [], shares: [], agents: [], lastAgentCall: null, jobs: [], ...to });

test("the way of working is one of three, and none until the user has chosen", () => {
  assert.equal(words.modeOf(state()), "send");
  assert.equal(words.modeOf(state({ practice: true })), "practise");
  assert.equal(words.modeOf(state({ on: false, practice: true })), "off");
  assert.equal(words.modeOf(state({ on: false, answered: false })), "");
});

test("a place an unfinished job holds is not told as an application that went out", () => {
  assert.equal(words.dailyLine({ limit: 15, used: 7, sent: 0 }), "0 of 15 sent in the last 24 hours. 7 unfinished jobs hold places too.");
  assert.match(words.dailyLine({ limit: 15, used: 4, sent: 3 }), /^3 of 15 sent .* 1 unfinished job holds a place too\.$/);
});

test("the menu bar's panel says what goes out, and never that something does when nothing can", () => {
  assert.deepEqual(words.panelOf(state(), 1, false), { title: "9 out, 6 to go", text: "Autopilot is on. One job needs you.", resting: false });
  assert.equal(words.panelOf(state({ daily: { limit: 15, used: 15, sent: 12 } }), 0, false).title, "12 out, done for now");
  assert.deepEqual(words.panelOf(state({ on: false }), 0, false), { title: "Paused until you say so", text: "It goes on finding jobs, but sends nothing.", resting: true });
  assert.match(words.panelOf(state({ practice: true }), 0, false).text, /Nothing is sent/);
  assert.match(words.panelOf(state({ on: false, answered: false }), 2, false).text, /not set up\. 2 jobs need you/);
  assert.equal(words.panelOf(state({ waits: "Saturday is switched off for Autopilot." }), 0, false).text, "Saturday is switched off for Autopilot.");
  assert.equal(words.panelOf(state(), 3, true).title, "Not answering");
});

test("the page never reads as if applications went out when none can", () => {
  assert.equal(words.headlineOf(state()).title, "Up to 15 a day, by itself");
  assert.match(words.headlineOf(state()).text, /^9 of 15 sent in the last 24 hours\. You/);
  assert.equal(words.headlineOf(state({ practice: true })).title, "Practising, nothing goes out");
  assert.equal(words.headlineOf(state({ on: false })).title, "You decide, job by job");
  assert.match(words.headlineOf(state({ on: false, now: true })).text, /because you asked/);
  assert.equal(words.nowLine(state({ waits: "Saturday is switched off for Autopilot." })).words, "Saturday is switched off for Autopilot.");
  assert.match(words.nowLine(state({ practice: true })).words, /Nothing is sent/);
  assert.match(words.nowLine(state({ on: false })).words, /goes on finding jobs/);
  assert.equal(words.nowLine(state({ on: false, parts: { ...ALL, search: false } })).words, "Resting.");
});

test("the lowest match says how many waiting jobs it leaves", () => {
  assert.equal(words.matchLine([0.9, 0.7, 0.4], 0.7), "2 of the 3 waiting jobs match that well.");
  assert.equal(words.matchLine([0.9], 0.95), "0 of the 1 waiting job matches that well.");
  assert.equal(words.matchLine([0.9, 0.7], 0.7), "All 2 waiting jobs match that well.");
  assert.match(words.matchLine([], 0.7), /No job is waiting/);
});

test("switching a part on is asked about when applications could go out for it", () => {
  const missing = { ...ALL, tailor: false };
  assert.equal(words.letsOut("tailor", state({ parts: missing })), true);
  assert.equal(words.letsOut("tailor", state({ parts: missing, practice: true })), false);
  assert.equal(words.letsOut("tailor", state({ parts: missing, on: false })), false);
  assert.equal(words.letsOut("tailor", state({ parts: { ...missing, search: false } })), false);
  // What was asked for by hand goes out whatever Autopilot does.
  assert.equal(words.letsOut("apply", state({ on: false, parts: { ...ALL, apply: false } })), true);
});

test("a switched-off part takes its pages away, and Settings always stays", () => {
  assert.deepEqual(NAV.map(({ view }) => [view, partOf(view)]), [["jobs", "search"], ["applications", "apply"], ["cvs", "tailor"], ["profile", null], ["settings", null], ["autopilot", "apply"]]);
  assert.equal(homeOf(ALL), "#jobs");
  assert.equal(homeOf({ ...ALL, search: false }), "#applications");
  assert.equal(homeOf({ search: false, tailor: false, apply: false }), "#profile");
});

test("every setting has one home, next to what it changes", () => {
  // The guided setup passes by some of them once, on the way to a first start; their home is still a page.
  const files = globSync("**/*.{ts,tsx}", { cwd: WEB }).filter((f) => f !== join("core", "autopilot-words.ts") && f !== CHOOSER && f !== join("core", "setup-words.ts") && !f.startsWith("setup"));
  const text = new Map(files.map((f) => [f, readFileSync(join(WEB, f), "utf8")]));
  const forms = [words.AUTOPILOT_LIMITS, words.FOLLOWING_UP, words.MAILBOX, words.KEPT_FOR_YOU, words.AGENT, words.TIME_ZONE, PORTAL_CAPS];
  // The search page has a test of its own; the endpoint and the mailbox are saved by routes that also hold a key; a role's model is named after its role.
  const own = /^(search|companies|model|mail|pipeline\.accounts|harness\.custom)\.|^models\.(writer|judge)_model$/;
  for (const { key } of DEFINITIONS.filter((d) => !own.test(d.key))) {
    const homes = [...forms.filter((f) => f.includes(key)).map(() => "a form"), ...[...text].filter(([, t]) => t.includes(`"${key}"`)).map(([f]) => f)];
    assert.equal(homes.length, 1, `${key}: ${homes.join(", ") || "none"}`);
  }
  for (const name of ["AUTOPILOT_LIMITS", "FOLLOWING_UP", "MAILBOX", "KEPT_FOR_YOU", "AGENT", "TIME_ZONE"]) {
    assert.equal([...text].filter(([, t]) => t.includes(`only={${name}}`)).length, 1, `${name} is drawn once`);
  }
});
