// The ledger: moving the old tracker over once, importing the earlier runs with a count check,
// matching one role across spellings, and applications the user adds by hand, given as
// commands.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";

import { openCore, type Core } from "../src/core/core.ts";
import { startCore } from "./core-kit.ts";

const NOW = "2026-11-15T20:00:00.000Z";

const TRACKER = `
- company: Acme GmbH
  role: Machine Learning Intern
  status: Applied
  source_url: https://example.test/acme/1
  date_status_changed: "2026-11-01"
- company: Beta AG
  role: Data Student
  status: Rejected
  date_status_changed: "2026-11-02"
`;

// The columns of the removed run store that the import reads, as a user's state database has them.
const OLD_TABLES = `
CREATE TABLE runs (id TEXT PRIMARY KEY, dry_run INTEGER NOT NULL, phase TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE jobs (run_id TEXT NOT NULL, job_id TEXT NOT NULL, state TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (run_id, job_id));
CREATE TABLE postings (id TEXT PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL, company TEXT NOT NULL, title TEXT NOT NULL, location TEXT NOT NULL,
  description TEXT NOT NULL, apply_url TEXT NOT NULL, content_hash TEXT NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL);
CREATE TABLE applications (run_id TEXT NOT NULL, job_id TEXT NOT NULL, agent TEXT NOT NULL, system TEXT NOT NULL, apply_url TEXT NOT NULL, claimed_at TEXT NOT NULL,
  submit_clicked_at TEXT, PRIMARY KEY (run_id, job_id));
`;

/** Writes what earlier runs left into the old run store's tables, which nothing writes any more. */
function seedHistory(stateDb: string): void {
  const db = new DatabaseSync(stateDb);
  db.exec(OLD_TABLES);
  const run = (id: string, dry: number) =>
    db.prepare("INSERT INTO runs (id, dry_run, phase, status, started_at, updated_at) VALUES (?, ?, 'reporting', 'finished', ?, ?)").run(id, dry, NOW, NOW);
  const job = (runId: string, id: string, company: string | null, title: string, state: string, clicked = false) => {
    if (company !== null) {
      db.prepare(
        "INSERT INTO postings (id, source, source_id, company, title, location, description, apply_url, content_hash, first_seen, last_seen) VALUES (?, 'greenhouse', ?, ?, ?, 'Berlin', 'x', ?, ?, ?, ?)",
      ).run(id, id, company, title, `https://example.test/${id}`, id, NOW, NOW);
    }
    db.prepare("INSERT INTO jobs (run_id, job_id, state, updated_at) VALUES (?, ?, ?, ?)").run(runId, id, state, NOW);
    if (clicked) {
      db.prepare("INSERT INTO applications (run_id, job_id, agent, system, apply_url, claimed_at, submit_clicked_at) VALUES (?, ?, 'a', 'greenhouse', ?, ?, ?)").run(
        runId,
        id,
        `https://example.test/${id}`,
        NOW,
        NOW,
      );
    }
  };
  run("run-live", 0);
  run("run-dry", 1);
  job("run-live", "acme-other-board", "Acme Services", "Machine Learning Intern (m/w/d)", "submitted");
  job("run-live", "gamma", "Gamma SE", "AI Engineer", "needs-you");
  job("run-live", "failed", "Epsilon", "Platform Engineer", "failed");
  job("run-dry", "dry", "Zeta", "Research Intern", "needs-you");
  job("run-dry", "clicked", "Delta", "Backend Student", "failed", true);
  db.close();
}

function folders(t: TestContext): { data: string; stateDb: string } {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-ledger-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const data = join(dir, "data");
  mkdirSync(join(data, "applications"), { recursive: true });
  writeFileSync(join(data, "applications", "tracker.yml"), TRACKER);
  return { data, stateDb: join(dir, "state.db") };
}

function open(t: TestContext, at: { data: string; stateDb: string }): Core {
  const core = openCore(at.data, () => new Date(NOW), { stateDb: at.stateDb });
  t.after(() => core.close());
  return core;
}

/** A core the test closes itself, to open the same data again. */
const openOnce = (at: { data: string; stateDb: string }): Core => openCore(at.data, () => new Date(NOW), { stateDb: at.stateDb });

const give = (core: Core, name: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> => core.give(name, input, "cli");

const roles = async (core: Core) => (await give(core, "list_ledger"))["jobs"].map((j: any) => [j.company, j.role, j.status, j.origins.map((o: any) => o.source)]);

const history = async (core: Core, jobId: string) => (await give(core, "list_ledger", { job_id: jobId }))["events"].map((e: any) => [e.kind, e.who, e.reason, e.change.from, e.change.to]);

test("the earlier runs join what the tracker held, one entry per role, and the import reports the counts", async (t) => {
  const at = folders(t);
  seedHistory(at.stateDb);
  const core = open(t, at);

  const report = await give(core, "import_ledger", { reason: "moving over" });
  assert.deepEqual(report["sources"], [
    { source: "run_history", found: true, read: 3, stored: 3, unstored: [], replaced: true },
  ]);
  assert.deepEqual(await roles(core), [
    ["Acme GmbH", "Machine Learning Intern", "Applied", ["tracker", "run_history"]],
    ["Beta AG", "Data Student", "Rejected", ["tracker"]],
    ["Delta", "Backend Student", "NeedsYou", ["run_history"]],
    ["Gamma SE", "AI Engineer", "NeedsYou", ["run_history"]],
  ]);
  assert.deepEqual(await history(core, "job-1"), [
    ["job_added", "cli", "moved from the tracker", null, "Applied"],
    ["job_matched", "cli", "moving over", null, "run_history run-live/acme-other-board"],
  ]);
});

test("rows sharing a source value that is no web address stay separate roles", async (t) => {
  const at = folders(t);
  writeFileSync(
    join(at.data, "applications", "tracker.yml"),
    '- { company: Acme, role: AI Intern, source_url: "true" }\n- { company: Beta, role: Data Student, source_url: "true" }\n',
  );
  const core = open(t, at);
  await give(core, "import_ledger");
  assert.deepEqual((await give(core, "list_ledger"))["jobs"].map((j: any) => j.company), ["Acme", "Beta"]);
});

test("running the import twice changes nothing", async (t) => {
  const at = folders(t);
  seedHistory(at.stateDb);
  const core = open(t, at);
  const first = await give(core, "import_ledger");
  const snapshot = async () => [await give(core, "list_ledger"), ...(await Promise.all(["job-1", "job-2", "job-3", "job-4"].map((id) => history(core, id))))];
  const before = await snapshot();

  assert.deepEqual(await give(core, "import_ledger"), first);
  assert.deepEqual(await snapshot(), before);
});

test("a store whose counts differ is not marked replaced, until every row is stored", async (t) => {
  const at = folders(t);
  seedHistory(at.stateDb);
  const db = new DatabaseSync(at.stateDb);
  db.prepare("DELETE FROM postings WHERE id = 'gamma'").run();
  const core = open(t, at);

  const [runs] = (await give(core, "import_ledger"))["sources"];
  assert.deepEqual([runs.read, runs.stored, runs.replaced], [3, 2, false]);
  assert.deepEqual(runs.unstored, [{ ref: "run-live/gamma", why: "its posting is no longer kept" }]);
  assert.deepEqual(
    (await give(core, "list_ledger"))["imports"].map((i: any) => [i.source, i.replaced]),
    [["run_history", false], ["tracker", true]],
  );

  db.prepare(
    "INSERT INTO postings (id, source, source_id, company, title, location, description, apply_url, content_hash, first_seen, last_seen) VALUES ('gamma', 'greenhouse', 'gamma', 'Gamma SE', 'AI Engineer', 'Berlin', 'x', '', 'gamma', ?, ?)",
  ).run(NOW, NOW);
  db.close();
  assert.equal((await give(core, "import_ledger"))["sources"][0].replaced, true);
});

test("without a run history file nothing is marked replaced for it", async (t) => {
  const core = open(t, folders(t));
  assert.deepEqual((await give(core, "import_ledger"))["sources"][0], { source: "run_history", found: false, read: 0, stored: 0, unstored: [], replaced: false });
});

test("an application added by hand is in the ledger once, and importing afterwards adds no duplicate", async (t) => {
  const core = open(t, folders(t));
  const added = (await give(core, "add_application", { company: "Omega GmbH", role: "Working Student AI", reason: "applied on their site" }))["job"];
  assert.deepEqual([added.id, added.status], ["job-3", "Applied"]);
  assert.deepEqual(await history(core, "job-3"), [["job_added", "cli", "applied on their site", null, "Applied"]]);
  await assert.rejects(() => give(core, "add_application", { company: "Omega", role: "Werkstudent AI (m/w/d)" }), {
    message: "The ledger already has this role as job-3: Working Student AI at Omega GmbH (Applied).",
  });

  await give(core, "import_ledger");
  assert.deepEqual((await roles(core)).filter((r: any) => String(r[0]).startsWith("Omega")), [["Omega GmbH", "Working Student AI", "Applied", ["manual"]]]);
});

test("the import reads the run history the surfaces are set up with", async (t) => {
  const { cli, pipeline } = await startCore(t);
  seedHistory(pipeline.dbPath);
  const answer = await cli.give("import_ledger");
  assert.equal(answer.refused, null);
  assert.deepEqual([answer.data["sources"][0].found, answer.data["sources"][0].read], [true, 3]);
});

test("an entry keeps the application's folder, verdict and archived mark, empty at first", async (t) => {
  const { mcp } = await startCore(t);
  const added = await mcp.give("add_application", { company: "Acme", role: "ML Intern" });
  assert.equal(added.refused, null);
  const [job] = ((await mcp.give("list_ledger")).data as Record<string, any>)["jobs"];
  assert.deepEqual([job.folder, job.verdict, job.archived], ["", "", false]);
});

// The table the old tracker kept, as a user's database has it: no command creates it any more.
const OLD_TRACKER = `CREATE TABLE applications (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, company TEXT NOT NULL, role TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT '', source_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, verdict TEXT NOT NULL DEFAULT '', date_added TEXT NOT NULL,
  date_status_changed TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, channel TEXT NOT NULL DEFAULT 'manual', notes TEXT NOT NULL DEFAULT '')`;

type Old = { company: string; role: string; status: string; folder?: string; verdict?: string; added?: string; changed?: string; archived?: number; notes?: string };

function seedTracker(data: string, rows: Old[]): void {
  const db = new DatabaseSync(join(data, "otium.db"));
  db.exec(OLD_TRACKER);
  const insert = db.prepare("INSERT INTO applications (key, company, role, folder, status, verdict, date_added, date_status_changed, archived, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const r of rows) {
    insert.run(`${r.company}::${r.role}`.toLowerCase(), r.company, r.role, r.folder ?? "", r.status, r.verdict ?? "", r.added ?? "2026-10-01", r.changed ?? "2026-10-02", r.archived ?? 0, r.notes ?? "");
  }
  db.close();
}

function bare(t: TestContext): { data: string; stateDb: string } {
  const at = folders(t);
  rmSync(join(at.data, "applications", "tracker.yml"));
  return at;
}

test("every tracker row is moved into the ledger once, with what only the tracker held", async (t) => {
  const at = bare(t);
  seedTracker(at.data, [
    { company: "Acme", role: "ML Intern", status: "Applied", folder: "applications/Acme_ML", verdict: "apply", added: "2026-09-03", notes: "sent by mail" },
    { company: "Beta", role: "Data Student", status: "Rejected", folder: "applications/_archive/Beta", archived: 1 },
    { company: "Nameless", role: "", status: "Applied" },
  ]);
  const core = openOnce(at);
  const jobs = (await give(core, "list_ledger"))["jobs"];
  assert.deepEqual(
    jobs.map((j: any) => [j.company, j.status, j.folder, j.verdict, j.archived, j.notes, j.addedAt.slice(0, 10)]),
    [
      ["Acme", "Applied", "applications/Acme_ML", "apply", false, "sent by mail", "2026-09-03"],
      ["Beta", "Rejected", "applications/_archive/Beta", "", true, "", "2026-10-01"],
    ],
  );
  const events = await history(core, "job-1");
  core.close();
  // The old table goes once its rows are in the ledger; a copy of them is kept as a file.
  const after = new DatabaseSync(join(at.data, "otium.db"));
  assert.equal(after.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'applications'").get(), undefined);
  after.close();
  const kept = JSON.parse(readFileSync(join(at.data, "backup", "applications-table.json"), "utf8"));
  assert.deepEqual(kept.map((r: any) => r.company).sort(), ["Acme", "Beta", "Nameless"]);
  const again = open(t, at);
  assert.deepEqual((await give(again, "list_ledger"))["jobs"], jobs);
  assert.deepEqual(await history(again, "job-1"), events);
});

test("an entry the ledger already holds takes the tracker's status, and keeps both notes", async (t) => {
  const at = bare(t);
  const first = openOnce(at);
  await give(first, "add_application", { company: "Acme", role: "ML Intern" });
  await give(first, "update_application", { job_id: "job-1", notes: "met them at a fair" });
  first.close();
  const db = new DatabaseSync(join(at.data, "otium.db"));
  db.exec("DROP TABLE IF EXISTS applications");
  db.close();
  seedTracker(at.data, [{ company: "Acme", role: "ML Intern", status: "Interviewing", notes: "call on Friday" }]);
  const [job] = (await give(open(t, at), "list_ledger"))["jobs"];
  assert.deepEqual([job.id, job.status, job.notes], ["job-1", "Interviewing", "met them at a fair\ncall on Friday"]);
});

test("two rows for one role become one entry with the status of the row changed last; with two folders they stay two", async (t) => {
  const at = bare(t);
  seedTracker(at.data, [
    { company: "Acme", role: "Machine Learning Intern", status: "Drafting", folder: "applications/Acme_new", changed: "2026-10-02" },
    { company: "Acme", role: "Machine Learning Intern (m/w/d)", status: "Applied", folder: "applications/Acme_new", changed: "2026-10-09" },
    { company: "Beta", role: "Data Intern", status: "Drafting", folder: "applications/Beta_old", changed: "2026-10-02" },
    { company: "Beta", role: "Data Intern (m/w/d)", status: "Applied", folder: "applications/Beta_new", changed: "2026-10-09" },
  ]);
  const jobs = (await give(open(t, at), "list_ledger"))["jobs"];
  assert.deepEqual(jobs.map((j: any) => [j.company, j.status, j.folder]), [["Acme", "Applied", "applications/Acme_new"], ["Beta", "Drafting", "applications/Beta_old"], ["Beta", "Applied", "applications/Beta_new"]]);
});

test("a tracker.yml that cannot be read is left where it is, and the core still opens", async (t) => {
  const at = folders(t);
  writeFileSync(join(at.data, "applications", "tracker.yml"), "- company: [");
  const core = open(t, at);
  assert.deepEqual((await give(core, "list_ledger"))["jobs"], []);
  assert.ok(existsSync(join(at.data, "applications", "tracker.yml")));
});
