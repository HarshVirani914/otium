// What the pipeline reads of a page in a real browser: forms built from web components must
// show, or an open application form is taken for none.

import assert from "node:assert/strict";
import { test } from "node:test";

import { chromium } from "playwright";

import { capturePage, type PageBrowser } from "../src/applying/page.ts";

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
