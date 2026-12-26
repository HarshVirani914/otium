// The question where the user found the job: answered truthfully from where Otium found it, in the
// form's own options, so it does not stop an application.

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { asksWhereFound, whereFound } from "../src/answers/where-found.ts";
import { applyingCore } from "./core-apply-kit.ts";

test("the question is recognised in both languages, and others that sound alike are not", () => {
  for (const q of [
    "How did you hear about us?",
    "How did you hear about this job? *",
    "Where did you find this job?",
    "How did you find out about this position?",
    "Wo hast du die Stelle gefunden?",
    "Wie sind Sie auf uns aufmerksam geworden?",
    "Wie haben Sie von dieser Stelle erfahren?",
    "Woher haben Sie von uns gehört?",
  ]) assert.equal(asksWhereFound(q), true, q);
  for (const q of [
    "Wie erfahren sind Sie mit Python?",
    "Where did you study?",
    "How did you learn Python?",
    "Wo haben Sie zuletzt gearbeitet?",
    "How did you find working in a team?",
    "Who referred you?",
    "Where do you live?",
  ]) assert.equal(asksWhereFound(q), false, q);
});

test("the closest true option is taken, and never one that names another place", () => {
  const q = "Wo hast du die Stelle gefunden?";
  assert.equal(whereFound(q, "company", ["LinkedIn", "ExampleCorp Karriereseite", "Freunde"]), "ExampleCorp Karriereseite");
  assert.equal(whereFound(q, "linkedin", ["ExampleCorp Karriereseite", "LinkedIn", "Indeed"]), "LinkedIn");
  assert.equal(whereFound(q, "xing", ["LinkedIn", "Jobbörse", "Sonstiges"]), "Jobbörse");
  assert.equal(whereFound(q, "bundesagentur", ["LinkedIn", "Agentur für Arbeit"]), "Agentur für Arbeit");
  assert.equal(whereFound(q, "stepstone", ["LinkedIn", "Friend", "Other"]), "Other");
  assert.equal(whereFound(q, "company", ["LinkedIn company page", "Career fair", "Website"]), "Website");
  assert.equal(whereFound(q, "indeed", ["LinkedIn", "Freunde, Familie oder Bekannte"]), null);
});

test("a form without options gets a short text in the question's language", () => {
  assert.equal(whereFound("How did you hear about us?", "linkedin", undefined), "LinkedIn");
  assert.equal(whereFound("How did you hear about us?", "company", undefined), "Company career page");
  assert.equal(whereFound("Wie sind Sie auf uns aufmerksam geworden?", "company", []), "Karriereseite des Unternehmens");
});

const Q = "Where did you find this job?";
const OPTIONS = ["ExampleCorp careers page", "LinkedIn", "Friends or family"];

/** An applying task whose job came from the company's own board, with nothing in the answer bank. */
async function applying(t: TestContext) {
  const kit = await applyingCore(t);
  for (const { id } of (await kit.give("list_answers", {}, "dashboard"))["answers"]) await kit.give("remove_answer", { id }, "dashboard");
  const task = (await kit.give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  const waiting = async (): Promise<number> => (await kit.give("list_needs_you"))["jobs"].length;
  return { ...kit, on, waiting };
}

test("the agent is told the answer, records it, and the job goes on", async (t) => {
  const { on, waiting, give } = await applying(t);
  const out = await on("resolve_questions", { questions: [{ question: Q, required: true, options: OPTIONS }] });
  assert.deepEqual([out["answers"][0].status, out["answers"][0].answer, out["answers"][0].source], ["answered", OPTIONS[0], "rule"]);
  assert.deepEqual(out["write"], []);
  assert.deepEqual((await give("list_answers", {}, "dashboard"))["pending"], [], "nothing is left for the user");
  const kept = await on("record_form_value", { field: Q, value: OPTIONS[0], required: true, source: "rule", control: "select", options: OPTIONS });
  assert.deepEqual([kept["needsYou"], kept["source"], kept["ref"]], [null, "rule", "where-found"]);
  assert.equal(await waiting(), 0);
});

test("a value the agent chose itself is corrected instead of parking the job", async (t) => {
  const { on, waiting } = await applying(t);
  const wrong = { field: Q, value: "LinkedIn", required: true, source: "written", ref: "guess", confidence: 0.5, control: "select", options: OPTIONS };
  await assert.rejects(on("record_form_value", wrong), /ExampleCorp careers page/);
  assert.equal(await waiting(), 0);
  // The same question as a group of tick boxes is still no consent.
  const ticked = await on("record_form_value", { ...wrong, value: OPTIONS[0], control: "checkbox" });
  assert.deepEqual([ticked["needsYou"], ticked["source"]], [null, "rule"]);
});

test("the user's own answer comes first, unless the form does not offer it", async (t) => {
  const { on, give } = await applying(t);
  await give("save_answer", { question: Q, answer: "LinkedIn" }, "dashboard");
  const ask = async (options: string[]) => (await on("resolve_questions", { questions: [{ question: Q, required: true, options }] }))["answers"][0];
  assert.deepEqual([(await ask(OPTIONS)).answer, (await ask(OPTIONS)).source], ["LinkedIn", "answers"]);
  const without = ["ExampleCorp careers page", "Friends or family"];
  assert.deepEqual([(await ask(without)).answer, (await ask(without)).source], [without[0], "rule"]);
  const kept = await on("record_form_value", { field: Q, value: without[0], required: true, source: "rule", control: "select", options: without });
  assert.equal(kept["needsYou"], null);
});

test("when no option is true the question stays the user's", async (t) => {
  const { on } = await applying(t);
  const out = await on("resolve_questions", { questions: [{ question: Q, required: true, options: ["LinkedIn", "Friends or family"] }] });
  assert.equal(out["answers"][0].status, "unknown");
});

test("a question that asks for more, or for a consent, is not answered by this rule", async (t) => {
  for (const q of [
    "How did you hear about us, and why do you want to work here?",
    "How did you hear about us? What do you know about our products?",
    "How did you hear about us? I agree to the privacy policy.",
    "How did you hear about us and may we share your data with partners?",
  ]) assert.equal(asksWhereFound(q), false, q);
  assert.equal(whereFound(Q, "company", ["Website, and I accept the terms and conditions", "LinkedIn"]), null);
  const { on } = await applying(t);
  const out = await on("record_form_value", { field: "How did you hear about us and do you accept our terms?", value: "yes", required: true, source: "rule", control: "checkbox" });
  assert.ok(out["needsYou"], "a consent stays the user's");
});

test("without the form's options only the rule's own words are recorded, never other text of the agent", async (t) => {
  const { on, waiting } = await applying(t);
  const text = { field: Q, required: true, source: "rule", control: "text" };
  await assert.rejects(on("record_form_value", { ...text, value: "On your website, and I have ten years of Kubernetes experience" }), /Company career page/);
  await assert.rejects(on("record_form_value", { ...text, value: OPTIONS[0], control: "select" }), /options/);
  assert.equal((await on("record_form_value", { ...text, value: "Company career page" }))["needsYou"], null);
  assert.equal(await waiting(), 0);
});
