// The anchor session that keeps the agent's browser up: open while it is wanted, closed when it
// is not, and opened again when the browser dropped it. Driven against the fake Playwright MCP.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { BrowserAnchor } from "../src/boards/browser-anchor.ts";
import { FakeBrowser } from "./fake-browser.ts";

const fake = new FakeBrowser();
before(() => fake.start());
after(() => fake.close());

const sessions = (): number => fake.sessionCount;

test("a session is held while the browser is wanted and ended when it is not", async () => {
  let wanted = true;
  const anchor = new BrowserAnchor(fake.origin, () => wanted);
  await anchor.check();
  assert.equal(sessions(), 1);
  await anchor.check();
  assert.equal(sessions(), 1, "a second check reuses the session");
  wanted = false;
  await anchor.check();
  assert.equal(sessions(), 0);
  await anchor.stop();
});
