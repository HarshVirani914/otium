// The anchor session that keeps the agent's browser up: it opens the browser for a run, and holds
// one that is already open while a tab waits for the user, but never opens one for a waiting tab
// alone. Driven against the fake Playwright MCP.

import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

import { BrowserAnchor } from "../src/boards/browser-anchor.ts";
import { FakeBrowser } from "./fake-browser.ts";

const fake = new FakeBrowser();
before(() => fake.start());
beforeEach(() => fake.reset());
after(() => fake.close());

const sessions = (): number => fake.sessionCount;

/** An anchor over a state the test changes: whether a run goes, a tab waits, and Chrome is open. */
function anchored() {
  const state = { running: false, waiting: false, up: false };
  return { state, anchor: new BrowserAnchor(fake.origin, { running: () => state.running, waiting: () => state.waiting, up: () => state.up }) };
}

test("a session is held while a run goes and ended when nothing needs it", async () => {
  const { state, anchor } = anchored();
  state.running = true;
  await anchor.check();
  assert.equal(sessions(), 1);
  await anchor.check();
  assert.equal(sessions(), 1, "a second check reuses the session");
  state.running = false;
  await anchor.check();
  assert.equal(sessions(), 0);
  await anchor.stop();
});

test("a tab left for the user opens no browser after a restart, when that tab is gone", async () => {
  const { state, anchor } = anchored();
  state.waiting = true;
  await anchor.check();
  assert.deepEqual([sessions(), fake.calls], [0, []]);
  await anchor.stop();
});

test("a tab left for the user keeps the browser the run had open, until it is dealt with", async () => {
  const { state, anchor } = anchored();
  Object.assign(state, { running: true, waiting: true, up: true });
  await anchor.check();
  state.running = false;
  await anchor.check();
  assert.equal(sessions(), 1);
  state.waiting = false;
  await anchor.check();
  assert.equal(sessions(), 0);
  await anchor.stop();
});

test("a browser opened by the user from a waiting job is held on to", async () => {
  const { state, anchor } = anchored();
  Object.assign(state, { waiting: true, up: true });
  await anchor.check();
  assert.equal(sessions(), 1);
  await anchor.stop();
});

test("a browser the user closes while no run goes is not opened again", async () => {
  const { state, anchor } = anchored();
  Object.assign(state, { waiting: true, up: true });
  await anchor.check();
  state.up = false;
  const asked = fake.calls.length;
  await anchor.check();
  await anchor.check();
  assert.equal(sessions(), 0);
  assert.equal(fake.calls.length, asked);
  await anchor.stop();
});
