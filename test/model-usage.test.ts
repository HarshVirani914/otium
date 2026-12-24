// What the models cost: each call written as an event in otium.db, the sums the `model_usage`
// command answers per run and per job, and the one-time move of the old writer and judge
// settings to the model roles.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";

import { openCore } from "../src/core/core.ts";
import type { CallRecord } from "../src/core/model-call.ts";
import { usageSink } from "../src/core/model-usage.ts";
import { Settings } from "../src/settings/store.ts";
import { makeReady, MODEL_ENV } from "./core-kit.ts";

const call = (over: Partial<CallRecord>): CallRecord => ({
  role: "writer", provider: "claude", model: "sonnet", run: null, job: null, ms: 2000, ok: true, reason: null, attempts: 1, tokens: { input: null, output: null }, ...over,
});

function core(t: TestContext) {
  const data = mkdtempSync(join(tmpdir(), "autopilot-usage-"));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  makeReady(data);
  const c = openCore(data, () => new Date("2026-12-02T08:00:00.000Z"), { env: { ...MODEL_ENV, AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64) } });
  t.after(() => c.close());
  return { data, usage: (input: Record<string, unknown> = {}) => c.give("model_usage", input, "cli") as Promise<Record<string, any>> };
}

test("usage is summed per run and per job, split by role", async (t) => {
  const { data, usage } = core(t);
  const record = usageSink(data, () => new Date("2026-12-02T08:00:00.000Z"));
  record(call({ run: "run-1", job: "job-4", ms: 1500, tokens: { input: 100, output: 20 }, provider: "lisa", model: "main-model" }));
  record(call({ role: "judge", run: "run-1", job: "job-4", ms: 500, provider: "lisa", model: "main-model", tokens: { input: 50, output: 5 } }));
  record(call({ run: "run-1", job: "job-5", ms: 3000, ok: false, reason: "refused" }));
  record(call({ run: "run-2", job: "job-6", ms: 1000 }));
  const all = await usage();
  const run1 = all["runs"].find((r: any) => r.id === "run-1");
  assert.deepEqual([run1.calls, run1.failed, run1.seconds, run1.inputTokens, run1.outputTokens], [3, 1, 5, 150, 25]);
  assert.deepEqual(Object.keys(run1.byRole).sort(), ["judge", "writer"]);
  assert.deepEqual(run1.byRole.writer.models.sort(), ["claude sonnet", "lisa main-model"]);
  const job5 = all["jobs"].find((j: any) => j.id === "job-5");
  assert.deepEqual([job5.calls, job5.failed, job5.inputTokens], [1, 1, null]);
  const only = await usage({ run: "run-2" });
  assert.deepEqual(only["runs"].map((r: any) => r.id), ["run-2"]);
  assert.deepEqual(only["jobs"].map((j: any) => j.id), ["job-6"]);
});

test("a call outside any task is kept under its role and still readable", async (t) => {
  const { data, usage } = core(t);
  usageSink(data)(call({ role: "mail" }));
  const db = new DatabaseSync(join(data, "otium.db"), { readOnly: true });
  const row = db.prepare("SELECT subject_kind, subject_id, kind FROM core_events WHERE kind = 'model_call'").get() as Record<string, string>;
  db.close();
  assert.deepEqual({ ...row }, { subject_kind: "system", subject_id: "mail", kind: "model_call" });
  assert.deepEqual((await usage())["runs"], []);
});

function oldSettings(rows: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "autopilot-migrate-"));
  Settings.open(dir).close();
  const db = new DatabaseSync(join(dir, "otium.db"));
  db.prepare("DELETE FROM settings_meta WHERE name IN ('migrated:model-roles', 'migrated:no-runs')").run();
  for (const [key, value] of Object.entries(rows)) db.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, 'then', 'cli')").run(key, JSON.stringify(value));
  db.close();
  return dir;
}

test("the old writer and judge settings move once to the model roles", (t) => {
  const dir = oldSettings({ "tailoring.writer": "endpoint", "tailoring.writer_model": "big", "tailoring.judge": "claude", "tailoring.judge_model": "opus" });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settings = Settings.open(dir);
  assert.deepEqual([settings.get("models.writer"), settings.get("models.writer_model"), settings.get("models.judge"), settings.get("models.judge_model")], ["lisa", "big", "claude", "opus"]);
  assert.throws(() => settings.get("tailoring.writer"), /no setting/);
  settings.set("models.writer", "claude", "cli");
  settings.close();
  assert.equal(Settings.open(dir).get("models.writer"), "claude");
});

test("a judge that was off, and a role that ran on Codex, take the new defaults", (t) => {
  const dir = oldSettings({ "tailoring.writer": "codex", "tailoring.writer_model": "gpt-x", "tailoring.judge": "off" });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settings = Settings.open(dir);
  assert.deepEqual([settings.get("models.writer"), settings.get("models.writer_model"), settings.get("models.judge"), settings.get("models.judge_model")], ["claude", "", "lisa", ""]);
});

test("settings only runs had are taken out once, and the others stay", (t) => {
  const dir = oldSettings({ "search.batch_size": 20, "search.shares.portals": 0.5, "pipeline.max_rounds": 2, "pipeline.autopilot.daily": 7 });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const settings = Settings.open(dir);
  assert.equal(settings.get("pipeline.autopilot.daily"), 7);
  assert.throws(() => settings.get("search.batch_size"), /no setting/);
  settings.close();
  const db = new DatabaseSync(join(dir, "otium.db"), { readOnly: true });
  const kept = (db.prepare("SELECT key FROM settings ORDER BY key").all() as { key: string }[]).map((r) => r.key);
  db.close();
  assert.deepEqual(kept, ["pipeline.autopilot.daily"]);
});
