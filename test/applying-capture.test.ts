// What the pipeline reads of a page in a real browser: forms built from web components and the
// documents of frames must show, or an open form or a confirmation inside them is missed.

import assert from "node:assert/strict";
import { test } from "node:test";

import { chromium } from "playwright";

import { capturePage } from "../src/applying/page.ts";
import type { PageBrowser } from "../src/core/places.ts";

test("the page read includes what web components render", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent("<apply-page></apply-page>");
  await page.evaluate(`(() => {
    const outer = document.querySelector("apply-page").attachShadow({ mode: "open" });
    outer.innerHTML = "<apply-fields></apply-fields>";
    outer.querySelector("apply-fields").attachShadow({ mode: "open" }).innerHTML = '<form><input type="file"></form>';
  })()`);
  const through: PageBrowser = {
    callTool: async (_name, args) => ({ isError: false, text: String(await page.evaluate(`(${args["function"]})()`)), images: [] }),
    scrub: async (text) => text,
  };
  const { html } = await capturePage(through);
  assert.match(html, /<form><input type="file"><\/form>/);
});

test("the page read includes every frame, with its address", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<main><h1>Careers</h1><iframe srcdoc="<h1>Thank you for applying</h1>"></iframe></main>`);
  await page.frameLocator("iframe").getByText("Thank you for applying").waitFor();
  const through: PageBrowser = {
    callTool: async (name, args) => {
      if (name === "browser_run_code_unsafe") {
        const run = new Function(`return (${String(args["code"])})`)() as (p: typeof page) => Promise<string>;
        return { isError: false, text: await run(page), images: [] };
      }
      return { isError: false, text: String(await page.evaluate(`(${args["function"]})()`)), images: [] };
    },
    scrub: async (text) => text,
  };
  const captured = await capturePage(through);
  assert.equal(captured.frames.length, 1);
  assert.match(captured.frames[0]?.html ?? "", /Thank you for applying/);
  assert.doesNotMatch(captured.html, /Thank you for applying<\/h1><\/body>/, "the frame's document is its own");
});

test("a browser that cannot list frames still gives the top page", async () => {
  const through: PageBrowser = {
    callTool: async (name) => (name === "browser_run_code_unsafe" ? { isError: true, text: "unknown tool", images: [] } : { isError: false, text: `AUTOPILOT_PAGE_${Buffer.from(JSON.stringify({ url: "https://x.example/", html: "<html></html>" })).toString("base64")}`, images: [] }),
    scrub: async (text) => text,
  };
  assert.deepEqual(await capturePage(through), { url: "https://x.example/", html: "<html></html>", frames: [] });
});
