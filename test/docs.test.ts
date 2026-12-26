// Keeps the documentation from naming what is not there: every relative link in a Markdown file
// leads to a file, and to a heading when it names one, and every docs page named in the code or in
// a setting file exists. It does not follow links to the web and does not judge what a page says.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
/** The changelog keeps the paths of its time; the skills and the vendored seed list are written for other repositories. */
const LEFT_OUT = /^(CHANGELOG\.md|registry\/seeds\/ats-scrapers\/|\.claude\/|\.agents\/)/;

const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((f) => f !== "" && !LEFT_OUT.test(f) && existsSync(join(ROOT, f)));

const read = (file: string): string => readFileSync(join(ROOT, file), "utf8");
const withoutCode = (text: string): string => text.replace(/^( *)```[\s\S]*?^\1```/gm, "").replace(/`[^`\n]*`/g, (code) => code.replace(/[()[\]]/g, " "));

/** The anchors GitHub gives a page's headings. */
function anchors(file: string): Set<string> {
  const seen = new Map<string, number>();
  const found = new Set<string>();
  for (const [, heading] of read(file).replace(/^```[\s\S]*?^```/gm, "").matchAll(/^#{1,6} +(.+)$/gm)) {
    const words = (heading as string).replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase();
    const slug = words.replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
    const times = seen.get(slug) ?? 0;
    seen.set(slug, times + 1);
    found.add(times === 0 ? slug : `${slug}-${times}`);
  }
  return found;
}

test("every relative link in the documentation leads somewhere", () => {
  const broken: string[] = [];
  for (const file of tracked.filter((f) => f.endsWith(".md"))) {
    const text = withoutCode(read(file));
    const links = [...text.matchAll(/\]\(([^)\s]+)\)/g), ...text.matchAll(/(?:src|srcset|href)="([^"]+)"/g)].map((m) => m[1] as string);
    for (const link of links) {
      if (/^[a-z][a-z+.-]*:/i.test(link)) continue;
      const [path = "", anchor] = link.split("#");
      const target = path === "" ? file : relative(ROOT, join(ROOT, dirname(file), decodeURIComponent(path)));
      if (!existsSync(join(ROOT, target))) broken.push(`${file}: ${link}`);
      else if (anchor && target.endsWith(".md") && statSync(join(ROOT, target)).isFile() && !anchors(target).has(anchor)) broken.push(`${file}: ${link} (no such heading)`);
    }
  }
  assert.deepEqual(broken, []);
});

test("every docs page the code or a setting file names exists", () => {
  const missing: string[] = [];
  for (const file of tracked.filter((f) => /\.(ts|tsx|sh|yml|json|md)$/.test(f) && f !== "test/docs.test.ts")) {
    for (const [, path] of read(file).matchAll(/(?<![\w./@-])(docs\/[\w./-]+\.(?:md|png|jpg|svg))/g)) {
      if (!existsSync(join(ROOT, path as string))) missing.push(`${file}: ${path}`);
    }
  }
  assert.deepEqual(missing, []);
});
