// Writes each page fixture's accessibility snapshot as the agent's browser would give it: the
// fixture's page.html (and frame files) opened at its own URL in a fresh headless Chromium, with
// every other request answered empty, then Playwright's AI-mode snapshot, the one Playwright MCP's
// browser_snapshot returns. Page reading is tested on these files. Opens no real site.
//
//   node scripts/snapshot-fixture.ts [test/fixtures/pages] [case ...]

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "playwright";

interface Case {
  url: string;
  frames: { url: string; file: string }[];
}

async function snapshot(dir: string): Promise<{ tree: string; frames: string[] }> {
  const c = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as Case;
  const files = new Map<string, string>([[c.url, join(dir, "page.html")], ...c.frames.map((f) => [f.url, join(dir, f.file)] as [string, string])]);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    // The page and its saved frames come from disk; anything else is empty, so no request leaves the machine.
    await context.route("**/*", async (route) => {
      const file = files.get(route.request().url());
      const document = route.request().resourceType() === "document";
      await route.fulfill({ status: 200, contentType: document ? "text/html; charset=utf-8" : "text/plain", body: file ? readFileSync(file, "utf8") : document ? "<html></html>" : "" });
    });
    const page = await context.newPage();
    await page.goto(c.url, { waitUntil: "load" });
    const tree = await page.ariaSnapshot({ mode: "ai" });
    const frames = page.frames().filter((f) => f !== page.mainFrame()).map((f) => f.url()).filter((u) => /^https?:/.test(u));
    return { tree, frames };
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const [root = "test/fixtures/pages", ...only] = process.argv.slice(2);
  const cases = readdirSync(root).filter((name) => statSync(join(root, name)).isDirectory() && (only.length === 0 || only.includes(name)));
  for (const name of cases.sort()) {
    const { tree, frames } = await snapshot(join(root, name));
    writeFileSync(join(root, name, "snapshot.yml"), `${tree}\n`);
    writeFileSync(join(root, name, "frames.json"), `${JSON.stringify(frames, null, 2)}\n`);
    console.log(`${name}: ${tree.split("\n").length} lines, ${frames.length} frames`);
  }
}

await main();
