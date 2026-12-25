// A question only the user can answer: it is listed for them, their answer goes into the answer
// bank, and the job handed back comes with their note.

import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { openCore } from "../src/core/core.ts";
import { applyingCore } from "./core-apply-kit.ts";
import type { TaskKit } from "./core-tasks-kit.ts";

const ANSWERS = new URL("../examples/user-data/answers.yml", import.meta.url).pathname;
/** A job in the apply stage and no answer kept: the one Autopilot needs to start is taken out again. */
async function emptyBank(t: TestContext) {
  const kit = await applyingCore(t);
  for (const { id } of (await kit.give("list_answers", {}, "dashboard"))["answers"]) await kit.give("remove_answer", { id }, "dashboard");
  return kit;
}

const QUESTION = "Do you hold a forklift licence?";

test("a question nothing answers is listed for the user, who answers it and hands the job back with a note", async (t) => {
  const { give, jobId } = await emptyBank(t);
  await give("import_answers", { path: ANSWERS }, "dashboard");
  const task = (await give("next_task"))["task"];
  assert.equal(task.note, null);
  await give("resolve_questions", { task_id: task.id, questions: [{ question: QUESTION, required: true }] });
  await give("report_task", { task_id: task.id, outcome: "needs_you", reason: `unanswered question: ${QUESTION}` });
  assert.deepEqual((await give("list_answers", {}, "dashboard"))["pending"], [{ question: QUESTION, jobs: [jobId] }]);
  await assert.rejects(give("save_answer", { question: QUESTION, answer: "No" }), { name: "Refusal" });
  await give("save_answer", { question: QUESTION, answer: "No" }, "dashboard");
  assert.deepEqual((await give("list_answers", {}, "dashboard"))["pending"], []);
  await assert.rejects(give("save_answer", { question: QUESTION, answer: "Yes" }, "dashboard"), /already answers/);
  await give("hand_back_job", { job_id: jobId, reason: "I answered it; carry on and submit." }, "dashboard");
  const again = (await give("next_task"))["task"];
  assert.equal(again.note, "I answered it; carry on and submit.");
  const found = await give("resolve_questions", { task_id: again.id, questions: [{ question: QUESTION, required: true }] });
  assert.equal(found["answers"][0].answer, "No");
});

const listed = async (give: Give): Promise<Record<string, any>> => give("list_answers", {}, "dashboard");
type Give = TaskKit["give"];

test("a user starts with an empty bank, and the first answer saved is kept in the database, not in a file", async (t) => {
  const { give, data } = await emptyBank(t);
  assert.deepEqual(await listed(give), { answers: [], pending: [] });
  await give("save_answer", { question: QUESTION, answer: "No" }, "dashboard");
  assert.deepEqual((await listed(give))["answers"].map((a: any) => [a.questions, a.answer]), [[[QUESTION], "No"]]);
  assert.equal(existsSync(join(data, "answers.yml")), false);
});

test("an entry can be edited, given another wording, and removed", async (t) => {
  const { give } = await emptyBank(t);
  const { id } = await give("save_answer", { question: QUESTION, answer: "No" }, "dashboard");
  await give("edit_answer", { id, answer: "Yes, since 2022" }, "dashboard");
  const other = "Hast du einen Staplerschein?";
  assert.deepEqual(await give("save_answer", { question: other, answer: "", id }, "dashboard"), { id, created: false });
  assert.deepEqual((await listed(give))["answers"], [{ id, questions: [QUESTION, other], answer: "Yes, since 2022" }]);
  await assert.rejects(give("edit_answer", { id, answer: "  " }, "dashboard"), /answer is empty/);
  await assert.rejects(give("edit_answer", { id: "nobody", answer: "x" }, "dashboard"), /There is no answer nobody/);
  await assert.rejects(give("edit_answer", { id, answer: "x" }), { name: "Refusal" }, "an agent may not change the bank");

  await give("save_answer", { question: "Another question?", answer: "A", id: "second" }, "dashboard");
  await assert.rejects(give("edit_answer", { id: "second", questions: [QUESTION] }, "dashboard"), /ambiguous/);
  assert.equal((await give("remove_answer", { id }, "dashboard"))["answers"].length, 1);
  await assert.rejects(give("remove_answer", { id }, "dashboard"), /There is no answer/);
});

test("an import seeds an empty bank from a file and is refused once there are entries", async (t) => {
  const { give } = await emptyBank(t);
  const dir = mkdtempSync(join(tmpdir(), "otium-answers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "broken.yml"), "answers: [unclosed");
  await assert.rejects(give("import_answers", { path: join(dir, "broken.yml") }, "dashboard"), /Cannot read answers/);
  await assert.rejects(give("import_answers", { path: "relative.yml" }, "dashboard"), /absolute path/);
  const imported = await give("import_answers", { path: ANSWERS }, "dashboard");
  assert.ok(imported["added"] > 0);
  await assert.rejects(give("import_answers", { path: ANSWERS }, "dashboard"), /kept already/);

  const out = await give("export_answers", { folder: dir }, "dashboard");
  assert.equal(out["entries"], imported["added"]);
  assert.equal(out["backup"], null);
  assert.equal(JSON.parse(readFileSync(join(dir, "answers.json"), "utf8")).answers.length, imported["added"]);
  assert.equal((await give("export_answers", { folder: dir }, "dashboard"))["backup"], null, "an unchanged export replaces nothing");
  await give("save_answer", { question: QUESTION, answer: "No" }, "dashboard");
  assert.match(String((await give("export_answers", { folder: dir }, "dashboard"))["backup"]), /answers\.json\.before-export-/);
});

test("an answers.yml an earlier version kept is carried into the database when the core opens, once", async (t) => {
  const data = mkdtempSync(join(tmpdir(), "otium-carry-"));
  copyFileSync(ANSWERS, join(data, "answers.yml"));
  let core = openCore(data);
  t.after(() => {
    core.close();
    rmSync(data, { recursive: true, force: true });
  });
  const give: Give = (command, input = {}, who = "dashboard") => core.give(command, input, who);
  const carried = (await listed(give))["answers"];
  assert.ok(carried.length > 0);
  assert.equal(readFileSync(join(data, "answers.yml"), "utf8"), readFileSync(ANSWERS, "utf8"), "the file is left as it was");

  for (const { id } of carried) await give("remove_answer", { id });
  core.close();
  core = openCore(data);
  assert.deepEqual((await listed(give))["answers"], [], "what the user removed does not come back from the file");
});

/** A task in the apply stage; `on` runs a command for it, `parked` says why the job waits for the user, or null. */
async function applying(t: Parameters<typeof applyingCore>[0]) {
  const kit = await emptyBank(t);
  const task = (await kit.give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  const parked = async (): Promise<string | null> => ((await kit.give("list_needs_you"))["jobs"].find((w: any) => w.job.id === kit.jobId)?.why ?? null);
  return { ...kit, task, on, parked };
}

const written = { source: "written", ref: "letter", confidence: 0.8 };

test("a yes/no answer comes from the bank or the profile, never from the agent: a written one parks the job", async (t) => {
  const { on, parked } = await applying(t);
  const out = await on("record_form_value", { field: "Do you hold a forklift licence?", value: "Yes", required: true, ...written });
  assert.match(out["needsYou"], /yes\/no|neither your profile nor your answer bank/i);
  assert.match((await parked()) ?? "", /forklift licence/);
});

test("a number or a date for the form comes from the profile only", async (t) => {
  const years = applying(t);
  const a = await years;
  const num = await a.on("record_form_value", { field: "Years of professional experience", value: "7", required: true, ...written });
  assert.ok(num["needsYou"], "a number the agent wrote");
  const b = await applying(t);
  const date = await b.on("record_form_value", { field: "Earliest start date", value: "01.02.2027", required: true, ...written });
  assert.ok(date["needsYou"], "a date the agent wrote");
});

test("a choice from a list is an option that equals the bank's or the profile's value, and a written one parks", async (t) => {
  const { on, give } = await applying(t);
  await give("save_answer", { question: "How did you hear about us?", answer: "Job board" }, "dashboard");
  const ok = await on("record_form_value", { field: "How did you hear about us?", value: "Job board", required: true, source: "answers", control: "select", options: ["LinkedIn", "Job board", "Friend"] });
  assert.equal(ok["needsYou"], null);
  await assert.rejects(on("record_form_value", { field: "How did you hear about us?", value: "Newspaper", required: true, source: "answers", control: "select", options: ["LinkedIn", "Job board", "Friend"] }), /option|bank/i);
  const guess = await on("record_form_value", { field: "Preferred working model", value: "Hybrid", required: true, control: "select", options: ["Remote", "Hybrid", "On-site"], ...written });
  assert.ok(guess["needsYou"], "a choice the agent made up");
});

test("free text may be written for a motivation question and is checked like the letter", async (t) => {
  const { on } = await applying(t);
  const fine = await on("record_form_value", { field: "Why do you want to work at ExampleCorp?", value: "I like building tools that dispatchers use every day.", required: true, control: "textarea", ...written });
  assert.equal(fine["needsYou"], null);
  await assert.rejects(on("record_form_value", { field: "Anything else you want to add?", value: "I have 14 years of Kubernetes and Terraform experience.", required: false, control: "textarea", ...written }), /14|Kubernetes|Terraform/);
  const other = await on("record_form_value", { field: "Describe your experience with SAP S/4HANA", value: "I worked with it.", required: true, control: "textarea", ...written });
  assert.ok(other["needsYou"], "free text that is not a motivation question is the user's");
});

test("consent: data processing and the talent pool are ticked, marketing never, any other terms go to the user", async (t) => {
  const { on, parked } = await applying(t);
  const processing = await on("record_form_value", { field: "I agree to the processing of my data for this application", value: "ticked", required: true, control: "checkbox", source: "rule" });
  assert.equal(processing["needsYou"], null);
  assert.equal(processing["ref"], "consent:processing");
  const pool = await on("record_form_value", { field: "Keep my profile in your talent pool", value: "ticked", required: false, control: "checkbox", source: "rule" });
  assert.equal(pool["ref"], "consent:talent_pool");
  await assert.rejects(on("record_form_value", { field: "Send me our newsletter and job alerts", value: "ticked", required: false, control: "checkbox", source: "rule" }), /never|marketing/i);
  const declined = await on("record_form_value", { field: "Send me our newsletter and job alerts", value: "not ticked", required: false, control: "checkbox", source: "rule" });
  assert.equal(declined["ref"], "consent:marketing");
  const terms = await on("record_form_value", { field: "I accept the general terms and conditions of the platform", value: "ticked", required: true, control: "checkbox", source: "rule" });
  assert.match(terms["needsYou"], /terms/i);
  assert.match((await parked()) ?? "", /general terms/);
});

test("every recorded value keeps its source and what it rests on, and a consent keeps its label", async (t) => {
  const { on, give, jobId } = await applying(t);
  await on("record_form_value", { field: "I agree to the processing of my data for this application", value: "ticked", required: true, control: "checkbox", source: "rule" });
  await on("record_form_value", { field: "Why do you want to work at ExampleCorp?", value: "I like building tools that dispatchers use every day.", required: true, control: "textarea", ...written });
  const answers = (await give("get_job", { job_id: jobId }))["application"].answers;
  assert.deepEqual(answers.map((a: any) => [a.field, a.source, a.ref]), [
    ["I agree to the processing of my data for this application", "rule", "consent:processing"],
    ["Why do you want to work at ExampleCorp?", "written", "letter"],
  ]);
});

test("the skill no longer holds the consent and answer rules as their only enforcement", () => {
  const skill = readFileSync(new URL("../hermes/skills/otium-run/SKILL.md", import.meta.url), "utf8");
  assert.doesNotMatch(skill, /Tick the consent the application needs/);
  assert.match(skill, /record_form_value/);
  assert.match(skill, /needsYou/);
});

test("a value that rests on a document follows the same kind rules as a written one", async (t) => {
  const { on, parked } = await applying(t);
  const yesNo = await on("record_form_value", { field: "Do you hold a forklift licence?", value: "Yes", required: true, source: "document", ref: "cv", confidence: 0.9 });
  assert.ok(yesNo["needsYou"], "a yes/no from a document");
  assert.match((await parked()) ?? "", /forklift licence/);
  const b = await applying(t);
  await assert.rejects(b.on("record_form_value", { field: "Anything else you want to add?", value: "I have 14 years of Kubernetes and Terraform experience.", required: false, control: "textarea", source: "document", ref: "cv", confidence: 0.9 }), /14|Kubernetes|Terraform/);
  const c = await applying(t);
  const other = await c.on("record_form_value", { field: "Describe your experience with SAP S/4HANA", value: "I worked with it.", required: true, control: "textarea", source: "document", ref: "cv", confidence: 0.9 });
  assert.ok(other["needsYou"], "free text that is not a motivation question");
});

test("a marketing box is never ticked even when the agent calls it a text field", async (t) => {
  const { on } = await applying(t);
  await assert.rejects(on("record_form_value", { field: "Send me our newsletter and job alerts", value: "ticked", required: false, control: "text", source: "rule" }), /never|marketing/i);
  const terms = await on("record_form_value", { field: "I accept the general terms and conditions of the platform", value: "yes", required: true, control: "select", options: ["yes", "no"], source: "rule" });
  assert.match(terms["needsYou"], /terms|consent/i);
});

/** The questions a waiting job still has for the user, as the Applications page lists them. */
const asks = async (give: Give, jobId: string): Promise<any[]> => (await give("track_applications", {}, "dashboard"))["applications"].find((a: any) => a.id === jobId).questions;
const REQUIRED = { questions: [{ question: QUESTION, required: true }] };

test("a form's question is answered and its job handed back in one step, and the answer is kept for every form", async (t) => {
  const { give, jobId, task, on } = await applying(t);
  await on("resolve_questions", REQUIRED);
  await on("report_task", { outcome: "needs_you", reason: "an unanswered question" });
  assert.deepEqual(await asks(give, jobId), [{ question: QUESTION, options: [] }]);
  const answer = (answers: unknown[], who?: "dashboard") => give("answer_and_hand_back", { job_id: jobId, answers }, who);
  await assert.rejects(answer([{ question: QUESTION, answer: "No", keep: true }]), { name: "Refusal" }, "an agent may not answer for the user");
  await assert.rejects(answer([{ question: QUESTION, answer: "  ", keep: true }], "dashboard"), /answer is empty/);
  await assert.rejects(answer([], "dashboard"));
  await assert.rejects(answer([{ question: "Another?", answer: "No", keep: true }], "dashboard"), /does not ask/);
  assert.equal((await give("get_job", { job_id: jobId }))["progress"].state, "needs_you", "a refused answer moves nothing");

  await answer([{ question: QUESTION, answer: "No", keep: true }], "dashboard");
  assert.deepEqual((await listed(give))["answers"].map((a: any) => a.answer), ["No"]);
  const again = (await give("next_task"))["task"];
  assert.notEqual(again.id, task.id);
  assert.match(again.note, /answered/);
  assert.equal((await give("resolve_questions", { task_id: again.id, ...REQUIRED }))["answers"][0].answer, "No");
});

test("an answer for this job only fills its form and never enters the bank", async (t) => {
  const { give, jobId, on } = await applying(t);
  await on("resolve_questions", REQUIRED);
  await on("report_task", { outcome: "needs_you", reason: "an unanswered question" });
  await give("answer_and_hand_back", { job_id: jobId, answers: [{ question: QUESTION, answer: "Yes, since 2022", keep: false }] }, "dashboard");
  assert.deepEqual((await listed(give))["answers"], []);
  const again = (await give("next_task"))["task"];
  const found = await give("resolve_questions", { task_id: again.id, ...REQUIRED });
  assert.equal(found["answers"][0].answer, "Yes, since 2022");
  const written = await give("record_form_value", { task_id: again.id, field: QUESTION, value: "Yes, since 2022", required: true, source: "answers" });
  assert.deepEqual([written["needsYou"], written["matchesResolved"]], [null, true]);
});

test("a question that parks the job while the form is filled in is asked with the page's options", async (t) => {
  const { give, jobId, on } = await applying(t);
  const options = ["Remote", "Hybrid", "On-site"];
  await on("record_form_value", { field: "Preferred working model", value: "Hybrid", required: true, control: "select", options, ...written });
  assert.deepEqual(await asks(give, jobId), [{ question: "Preferred working model", options }]);
  const answer = (value: string) => give("answer_and_hand_back", { job_id: jobId, answers: [{ question: "Preferred working model", answer: value, keep: false }] }, "dashboard");
  await assert.rejects(answer("Sometimes"), /not one of/);
  await answer("Remote");
  assert.equal((await give("next_task"))["task"].jobId, jobId);
});

test("a consent and a sent form are never offered as a question to answer", async (t) => {
  const consent = await applying(t);
  await consent.on("record_form_value", { field: "I accept the general terms and conditions of the platform", value: "ticked", required: true, control: "checkbox", source: "rule" });
  assert.deepEqual(await asks(consent.give, consent.jobId), []);
  await assert.rejects(consent.give("answer_and_hand_back", { job_id: consent.jobId, answers: [{ question: "x", answer: "y", keep: false }] }, "dashboard"), /does not ask/);
});
