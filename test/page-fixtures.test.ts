// Runs the proof check (pageProof, with each page's frames) and page reading (readPageKind, on the
// accessibility snapshot scripts/snapshot-fixture.ts wrote) over the real and rebuilt pages in
// test/fixtures/pages, and compares them with what each page really is: a success page must show
// exactly its proof level, any other page no proof at all, and every page it can tell its kind.
// A case marked known_failure must still fail the named check: when a fix turns it green, this
// test fails until the marker is removed, so a fixed case can never quietly break again.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { snapshotTree } from "../src/accounts/page.ts";
import { readPageKind } from "../src/applying/classify-page.ts";
import { pageProof } from "../src/applying/proof.ts";
import { GENERIC, loadRunbook } from "../src/applying/runbook.ts";

const ROOT = join(import.meta.dirname, "fixtures", "pages");
const RUNBOOKS = join(import.meta.dirname, "..", "runbooks");

type Kind = "success" | "form" | "form_in_modal" | "form_in_iframe" | "easy_apply" | "landing" | "login" | "error";
type Check = "proof" | "page";
interface Case {
  source: string;
  url: string;
  system: string;
  frames: { url: string; file: string }[];
  expect: Kind;
  proof?: "strong" | "medium";
  /** The job's title, where the page lists applications by title. */
  role?: string;
  known_failure?: { finding: string; checks: Check[]; why: string };
}

const KINDS: readonly Kind[] = ["success", "form", "form_in_modal", "form_in_iframe", "easy_apply", "landing", "login", "error"];
/** Pages page reading must tell exactly; a success page is the proof check's. */
const READ: readonly Kind[] = ["form", "form_in_modal", "form_in_iframe", "easy_apply", "landing", "login", "error"];

const cases = readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

/** What the case's page gets from today's code, check by check; null where the check says nothing about this kind. */
function verdicts(name: string, c: Case): Record<Check, boolean | null> {
  const html = readFileSync(join(ROOT, name, "page.html"), "utf8");
  const frames = c.frames.map((f) => ({ url: f.url, html: readFileSync(join(ROOT, name, f.file), "utf8") }));
  const runbook = loadRunbook(RUNBOOKS, c.system) ?? loadRunbook(RUNBOOKS, GENERIC);
  assert.ok(runbook, `${name}: no runbook ${c.system} and no generic one`);
  // The page was opened from the job's own apply URL, so that host is the job's site.
  const level = pageProof(runbook, { url: c.url, html, frames }, { applyUrl: c.url, role: c.role ?? "" })?.level ?? null;
  const read = { url: c.url, tree: snapshotTree(readFileSync(join(ROOT, name, "snapshot.yml"), "utf8")), frames: JSON.parse(readFileSync(join(ROOT, name, "frames.json"), "utf8")) as string[] };
  const page = READ.includes(c.expect) ? readPageKind({ runbooksDir: RUNBOOKS, origins: {} }, read).kind === c.expect : null;
  return { proof: level === (c.proof ?? null), page };
}

test("every fixture case is complete", () => {
  assert.ok(cases.length >= 8, `at least eight cases, found ${cases.length}`);
  for (const name of cases) {
    const dir = join(ROOT, name);
    for (const file of ["page.html", "snapshot.yml", "frames.json"]) assert.ok(existsSync(join(dir, file)), `${name}: ${file} (snapshots: node scripts/snapshot-fixture.ts)`);
    const c = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as Case;
    assert.ok(KINDS.includes(c.expect), `${name}: expect is one of ${KINDS.join(", ")}`);
    assert.ok(URL.canParse(c.url), `${name}: url`);
    assert.equal(c.expect === "success", c.proof !== undefined, `${name}: a proof level exactly when the page is a success`);
    for (const f of c.frames) assert.ok(existsSync(join(dir, f.file)) && URL.canParse(f.url), `${name}: frame ${f.file}`);
  }
});

for (const name of cases) {
  test(`page fixture ${name}`, (t) => {
    const c = JSON.parse(readFileSync(join(ROOT, name, "expect.json"), "utf8")) as Case;
    const got = verdicts(name, c);
    const known = new Set(c.known_failure?.checks ?? []);
    for (const check of ["proof", "page"] as const) {
      const ok = got[check];
      if (ok === null) continue;
      if (known.has(check)) {
        assert.equal(ok, false, `${name}: the ${check} check passes now; remove it from known_failure (${c.known_failure?.finding})`);
        t.diagnostic(`known failure ${c.known_failure?.finding}: ${check}: ${c.known_failure?.why}`);
      } else {
        assert.equal(ok, true, `${name}: the ${check} check is wrong for a ${c.expect} page`);
      }
    }
    for (const check of known) assert.notEqual(got[check], null, `${name}: known_failure names ${check}, which says nothing about a ${c.expect} page`);
  });
}
