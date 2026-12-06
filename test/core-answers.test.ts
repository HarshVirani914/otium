// A question only the user can answer: it is listed for them, their answer goes into the answer
// bank, and the job handed back comes with their note.

import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { applyingCore } from "./core-apply-kit.ts";

const ANSWERS = new URL("../examples/user-data/answers.yml", import.meta.url).pathname;
const QUESTION = "Do you hold a forklift licence?";

test("a question nothing answers is listed for the user, who answers it and hands the job back with a note", async (t) => {
  const { give, jobId, data } = await applyingCore(t);
  cpSync(ANSWERS, join(data, "answers.yml"));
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

test("with no answers.yml the bank is empty, and the first answer saved creates the file", async (t) => {
  const { give, data } = await applyingCore(t);
  assert.deepEqual(await give("list_answers", {}, "dashboard"), { answers: [], pending: [] });
  await give("save_answer", { question: QUESTION, answer: "No" }, "dashboard");
  assert.deepEqual((await give("list_answers", {}, "dashboard"))["answers"].map((a: any) => [a.questions, a.answer]), [[[QUESTION], "No"]]);
  assert.match(readFileSync(join(data, "answers.yml"), "utf8"), /forklift/);
});

test("an answers.yml that cannot be read is still refused, not taken for an empty bank", async (t) => {
  const { give, data } = await applyingCore(t);
  writeFileSync(join(data, "answers.yml"), "answers: [unclosed");
  await assert.rejects(give("list_answers", {}, "dashboard"), /Cannot read answers/);
});
