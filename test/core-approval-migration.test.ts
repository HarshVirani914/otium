// The migration that ends per-job approval, on the example user's database: the approval flag
// and the edit locks go, a job the gate held keeps its reasons as a failed check, and a ledger
// entry Queued takes the status its stage says. Read back through the dashboard's commands.

import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { startCore } from "./core-kit.ts";
import { UNDO_NO_RUNS } from "./old-runs.ts";

const AT = "2026-12-01T09:00:00.000Z";

/**
 * Puts the database back to the migration before (and the ones after it), as a user's is, with jobs no command can make
 * any more: ones waiting for a yes, and entries Queued. Seeded through SQL for that reason.
 */
function seedBefore(data: string): void {
  const db = new DatabaseSync(join(data, "otium.db"));
  try {
    db.exec(UNDO_NO_RUNS);
    db.exec(`
      DELETE FROM core_migrations WHERE number >= (SELECT MAX(number) - 10 FROM core_migrations);
      DROP TABLE autopilot_jobs;
      DROP TABLE autopilot;
      DROP TABLE asked_applications;
      DROP TABLE made_documents;
      ALTER TABLE core_sourcing ADD COLUMN collection TEXT;
      DROP TABLE core_base_cvs;
      DROP TABLE found_links;
      DROP TABLE found_jobs;
      DROP TABLE found_text;
      DROP TABLE found_boards;
      ALTER TABLE core_sources DROP COLUMN asked;
      ALTER TABLE core_sources DROP COLUMN missing_days;
      ALTER TABLE core_sources DROP COLUMN missing_on;
      CREATE TABLE core_facts (path TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, who TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (path, version));
      ALTER TABLE core_jobs ADD COLUMN approval TEXT CHECK (approval IN ('asked', 'given'));
      CREATE TABLE core_edits (job INTEGER PRIMARY KEY, started_at TEXT NOT NULL);
    `);
    const entry = (number: number, company: string, status: string) =>
      db.prepare("INSERT INTO core_ledger (number, company, role, url, status, added_at, updated_at) VALUES (?, ?, 'Data Intern', '', ?, ?, ?)").run(number, company, status, AT, AT);
    const job = (number: number, state: string, stoppedAt: string | null, why: string | null, approval: string | null) =>
      db.prepare("INSERT INTO core_jobs (number, state, stopped_at, why, approval) VALUES (?, ?, ?, ?, ?)").run(number, state, stoppedAt, why, approval);
    entry(1, "Held GmbH", "NeedsYou");
    job(1, "needs_you", "gated", "approve: critical new text: p-new", "asked");
    entry(2, "Asked AG", "NeedsYou");
    job(2, "needs_you", "staged", "approve before submitting: first application through greenhouse", "asked");
    entry(3, "Staged SE", "Queued");
    job(3, "staged", null, null, "given");
    entry(4, "Sent GmbH", "Queued");
    job(4, "applied", null, null, null);
    entry(5, "Retried AG", "Queued");
    job(5, "retrying", "selected", "a timeout", null);
    entry(6, "History KG", "Queued");
    // The agency's searches were once named with a character that cannot be typed.
    db.prepare("INSERT INTO core_sources (key, off, failures) VALUES (?, 1, 0)").run("bundesagentur\0KI Entwickler @ Hof");
    db.prepare("INSERT INTO core_edits (job, started_at) VALUES (1, ?)").run(AT);
  } finally {
    db.close();
  }
}

test("the approval flag, the edit locks and the Queued status are gone, each job where its stage says", async (t) => {
  const kit = await startCore(t, { seed: seedBefore });
  const give = async (command: string, input: Record<string, unknown> = {}) => {
    const answer = await kit.http.give(command, input);
    if (answer.refused !== null) throw new Error(answer.refused);
    return answer.data;
  };

  const statuses = (await give("list_ledger"))["jobs"].map((j: any) => [j.id, j.status]);
  assert.deepEqual(statuses, [["job-1", "NeedsYou"], ["job-2", "NeedsYou"], ["job-3", "Drafting"], ["job-4", "Submitted"], ["job-5", "Evaluated"], ["job-6", "Drafting"]]);
  const changed = (await give("list_ledger", { job_id: "job-3" }))["events"].filter((e: any) => e.kind === "job_status_changed");
  assert.deepEqual(changed.map((e: any) => e.change), [{ from: "Queued", to: "Drafting" }]);

  const waiting = (await give("list_needs_you"))["jobs"];
  assert.deepEqual(waiting.map((w: any) => [w.job.id, w.stoppedAt, w.why]), [
    ["job-1", "gated", "the gate's checks failed: critical new text: p-new"],
    ["job-2", "staged", "Otium no longer asks before sending (it asked: first application through greenhouse). Hand it back to send it, or skip it."],
  ]);
  assert.deepEqual((await give("get_job", { job_id: "job-3" }))["progress"], { state: "staged", stoppedAt: null, why: null, cause: null });

  assert.equal((await kit.http.give("hand_back_job", { job_id: "job-1" })).refused, "Job job-1 failed the gate's checks, so it is not sent as it is. Apply yourself and drop it as already applied, or skip it.");
  assert.equal((await give("hand_back_job", { job_id: "job-2" }))["progress"].state, "staged");

  const db = new DatabaseSync(join(kit.data, "otium.db"), { readOnly: true });
  try {
    const columns = db.prepare("SELECT name FROM pragma_table_info('core_jobs')").all().map((r) => r["name"]);
    assert.ok(!columns.includes("approval"), String(columns));
    assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'core_edits'").get(), undefined);
  } finally {
    db.close();
  }
});

test("a source switched off stays off when the agency's searches get names that can be typed", async (t) => {
  const { data } = await startCore(t, { seed: seedBefore });
  const db = new DatabaseSync(join(data, "otium.db"), { readOnly: true });
  t.after(() => db.close());
  assert.deepEqual(db.prepare("SELECT key, off FROM core_sources").all().map((r) => ({ ...r })), [{ key: "bundesagentur:KI Entwickler @ Hof", off: 1 }]);
});
