// Checks that scripts/scrub-fixture.ts refuses a fixture that still holds the user's data. The
// user here is a made-up one written into a throwaway otium.db, never the real profile; the
// tables are created by hand since the script only reads them.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const SCRIPT = join(import.meta.dirname, "..", "scripts", "scrub-fixture.ts");

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "scrub-data-"));
  const db = new DatabaseSync(join(dir, "otium.db"));
  db.exec("CREATE TABLE core_profile (version INTEGER, data TEXT); CREATE TABLE settings (key TEXT, value TEXT); CREATE TABLE core_ledger (company TEXT, role TEXT);");
  const profile = { about: { name: "Robin Quellenberg", email: "robin.q@mailbox.test", phone: "+49 151 23456789", city: "Erlangen" }, forms: { street: "Lindenweg 7" } };
  db.prepare("INSERT INTO core_profile VALUES (1, ?)").run(JSON.stringify(profile));
  db.prepare("INSERT INTO settings VALUES ('pipeline.accounts.address', ?)").run(JSON.stringify("jobs@robin-q.test"));
  db.prepare("INSERT INTO core_ledger VALUES ('Zephyr Turbinen GmbH', 'Working Student Turbine Data Analysis')").run();
  db.close();
  return dir;
}

function check(data: string, files: Record<string, string>): { status: number | null; out: string } {
  const dir = mkdtempSync(join(tmpdir(), "scrub-pages-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, "case"), { recursive: true });
      writeFileSync(join(dir, "case", name), text);
    }
    const r = spawnSync(process.execPath, [SCRIPT, "check", dir], { env: { ...process.env, AUTOPILOT_DATA: data }, encoding: "utf8" });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a fixture holding any real profile value is refused, without printing the value", () => {
  const data = dataDir();
  try {
    const leaks = [
      ["name", "<p>Welcome, Robin Quellenberg</p>"],
      ["glued initials", "<span>RQRobin Q.</span>"],
      ["email", "<p>robin.q@mailbox.test</p>"],
      ["phone with other spacing", "<p>0151 2345 6789</p>"],
      ["account address", "<p>jobs@robin-q.test</p>"],
      ["applied company", "<p>Thank you for applying to Zephyr Turbinen GmbH</p>"],
      ["applied role", "<td>Working Student Turbine Data Analysis</td>"],
      ["applied company in a host", '<a href="https://zephyr.myworkdayjobs.com/careers">Jobs</a>'],
      ["applied company in a slug", '<a href="/de-DE/zephyrgroup/login">Login</a>'],
      ["posting id", '<a href="/jobs/7c41b2e9-5d3a-4f86-9b20-c1e8a4d6f053/apply">Apply</a>'],
      ["session token", `<input type="hidden" value="${"a1B2".repeat(12)}">`],
    ];
    for (const [what, html] of leaks) {
      const r = check(data, { "page.html": html as string });
      assert.equal(r.status, 1, `${what} is refused`);
      assert.doesNotMatch(r.out, /Quellenberg|robin\.q@|23456789|Zephyr/, `${what}: the refusal names the kind, not the value`);
    }
    const clean = check(data, { "page.html": "<p>Welcome, Alex Muster (alex@example.com). Thank you for applying to Acme GmbH.</p><a href=\"/jobs/00000000-0000-4000-8000-000000000001/apply\">Again</a>" });
    assert.equal(clean.status, 0, clean.out);
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

test("without a user data directory only the generic checks run, and say so", () => {
  const r = check(join(tmpdir(), "no-such-otium-data"), { "page.html": "<p>someone@realmail.test</p>" });
  assert.equal(r.status, 1);
  assert.match(r.out, /mail address off the example domains/);
  const clean = check(join(tmpdir(), "no-such-otium-data"), { "page.html": "<p>alex@example.com</p>" });
  assert.equal(clean.status, 0);
  assert.match(clean.out, /only foreign mail addresses and tokens are checked/);
});
