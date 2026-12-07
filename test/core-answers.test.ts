// A question only the user can answer: it is listed for them, their answer goes into the answer
// bank, and the job handed back comes with their note.

import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { applyingCore } from "./core-apply-kit.ts";
import type { TaskKit } from "./core-tasks-kit.ts";

const ANSWERS = new URL("../examples/user-data/answers.yml", import.meta.url).pathname;
const QUESTION = "Do you hold a forklift licence?";

test("a question nothing answers is listed for the user, who answers it and hands the job back with a note", async (t) => {
  const { give, jobId } = await applyingCore(t);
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
  const { give, data } = await applyingCore(t);
  assert.deepEqual(await listed(give), { answers: [], pending: [] });
  await give("save_answer", { question: QUESTION, answer: "No" }, "dashboard");
  assert.deepEqual((await listed(give))["answers"].map((a: any) => [a.questions, a.answer]), [[[QUESTION], "No"]]);
  assert.equal(existsSync(join(data, "answers.yml")), false);
});

test("an entry can be edited, given another wording, and removed", async (t) => {
  const { give } = await applyingCore(t);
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
  const { give } = await applyingCore(t);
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
  const kit = await applyingCore(t);
  copyFileSync(ANSWERS, join(kit.data, "answers.yml"));
  kit.reopen();
  const carried = (await listed(kit.give))["answers"];
  assert.ok(carried.length > 0);
  assert.equal(readFileSync(join(kit.data, "answers.yml"), "utf8"), readFileSync(ANSWERS, "utf8"), "the file is left as it was");

  for (const { id } of carried) await kit.give("remove_answer", { id }, "dashboard");
  kit.reopen();
  assert.deepEqual((await listed(kit.give))["answers"], [], "what the user removed does not come back from the file");
});
