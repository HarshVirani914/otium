// A personal field a form requires is asked for, handed out and recorded by name; the value is
// never written to events. A field the profile lacks, or the user keeps for themself, parks the job.

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { Settings } from "../src/settings/store.ts";
import { applyingCore, setSetting } from "./core-apply-kit.ts";

const BORN = "1999-04-02";

async function applying(t: TestContext, profile: Record<string, unknown> = { dateOfBirth: BORN }) {
  const kit = await applyingCore(t);
  const saved = await kit.give("get_profile", {}, "dashboard");
  const next = { ...saved["profile"], forms: { ...saved["profile"].forms, ...profile } };
  await kit.give("save_profile", { profile: next, based_on: saved["version"] }, "dashboard");
  const task = (await kit.give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  const events = async () => (await kit.give("list_ledger", { job_id: kit.jobId }))["events"] as any[];
  const waiting = async () => ((await kit.give("list_needs_you"))["jobs"].find((w: any) => w.job.id === kit.jobId)?.why ?? null) as string | null;
  return { ...kit, task, on, events, waiting };
}

test("a required date of birth is returned and recorded by field and reason, never by value", async (t) => {
  const { on, events, jobId, give } = await applying(t);
  const handed = await on("get_personal_field", { field: "date_of_birth", reason: "The form marks Geburtsdatum as required" });
  assert.equal(handed["status"], "answered");
  assert.equal(handed["value"], BORN);
  const given = (await events()).filter((e) => e.kind === "personal_field_given");
  assert.deepEqual(given.map((e) => [e.change.to, e.reason]), [["date_of_birth", "The form marks Geburtsdatum as required"]]);
  assert.doesNotMatch(JSON.stringify(await events()), new RegExp(BORN));
  assert.doesNotMatch(JSON.stringify(await give("get_job", { job_id: jobId })), new RegExp(`${BORN}.*personal_field_given`));
});

test("a reason that carries the value is refused, so the value cannot reach the log through it", async (t) => {
  const { on } = await applying(t);
  await assert.rejects(on("get_personal_field", { field: "date_of_birth", reason: `The form wants ${BORN}` }), /value/i);
});

test("a field missing from the profile parks the job with the field named", async (t) => {
  const { on, waiting } = await applying(t, { dateOfBirth: "" });
  const out = await on("get_personal_field", { field: "date_of_birth", reason: "The form marks it required" });
  assert.equal(out["status"], "unknown");
  assert.equal(out["value"], null);
  assert.equal(out["needsYou"], "Form requires date_of_birth; add it to your profile");
  assert.equal(await waiting(), "Form requires date_of_birth; add it to your profile");
});

test("a field the user keeps for themself is never sent, whatever the profile holds", async (t) => {
  const kit = await applying(t);
  setSetting(kit.data, "pipeline.personal.withheld", ["date_of_birth"]);
  const out = await kit.on("get_personal_field", { field: "date_of_birth", reason: "The form marks it required" });
  assert.equal(out["value"], null);
  assert.match(out["needsYou"], /date_of_birth.*you/i);
  assert.match((await kit.waiting()) ?? "", /date_of_birth/);
  assert.equal((await kit.events()).filter((e) => e.kind === "personal_field_given").length, 0);
});

test("a salutation or salary needs its language or role type, and an unknown field name is refused", async (t) => {
  const { on } = await applying(t);
  await assert.rejects(on("get_personal_field", { field: "salutation", reason: "The form has a salutation field" }), /lang/);
  await assert.rejects(on("get_personal_field", { field: "shoe_size", reason: "The form asks it" }));
});

test("the withheld list takes only personal field names, and spelling variants of a name still withhold it", async (t) => {
  const kit = await applying(t);
  const settings = Settings.open(kit.data);
  t.after(() => settings.close());
  assert.throws(() => settings.set("pipeline.personal.withheld", ["shoe_size"], "test"), /not a personal field/);
  assert.throws(() => settings.set("pipeline.personal.withheld", ["date_of_birth", "birthday"], "test"), /birthday/);
  settings.set("pipeline.personal.withheld", ["Date Of Birth"], "test");
  const out = await kit.on("get_personal_field", { field: "date_of_birth", reason: "The form marks it required" });
  assert.equal(out["value"], null, "a variant spelling still withholds");
  assert.match(out["needsYou"], /date_of_birth/);
});

test("a withheld field is not in the task's personal list either, so the handout cannot leak what the tool refuses", async (t) => {
  const kit = await applyingCore(t);
  setSetting(kit.data, "pipeline.personal.withheld", ["phone", "date of birth"]);
  const task = (await kit.give("next_task"))["task"];
  const listed = Object.fromEntries(task.personal.map((p: any) => [p.field, p]));
  assert.deepEqual([listed["phone"].status, listed["phone"].value], ["withheld", null]);
  assert.equal(listed["date_of_birth"].value, null);
  assert.equal(listed["email"].status, "answered", "a field not listed is handed out as before");
});
