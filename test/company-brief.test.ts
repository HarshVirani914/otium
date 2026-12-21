// The company brief around writing: what a letter may say about the company, where the brief is
// kept, and how much the agent may browse for it. Claims are driven through writeFromBase with a
// stand-in writer and judge, the budget through the gate the browser proxy asks.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { companyBrief } from "../src/tailoring/brief.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";
import { setSetting } from "./core-apply-kit.ts";
import { GOOD, setupFromBase, withLetter } from "./from-base-kit.ts";

const BRIEF = companyBrief([{ about: "specific", text: "Acme moved invoice checks to a model with a person reviewing low scores.", source: "https://acme.example/blog" }]);
const INVENTED = "Your warehouses ship furniture across forty countries.";
const TRACED = "Your invoice checks moved to a model, with a person reviewing low scores.";

test("a claim that shares no words with any source is left to the judge, told that none was found", async (t) => {
  const s = setupFromBase(t, [withLetter([...GOOD.letter.paragraphs, INVENTED])], [{ problems: [{ quote: INVENTED, why: "the company notes do not say it" }] }]);
  const out = await s.run({ brief: BRIEF });
  assert.match(s.calls.judge[0]!, /furniture[\s\S]*no statement shares its words/);
  assert.ok(out.problems.some((p) => p.includes("furniture")), out.problems.join("\n"));
});

test("a claim the brief says goes to the judge with that point, and passes when the judge finds nothing", async (t) => {
  const s = setupFromBase(t, [withLetter([...GOOD.letter.paragraphs, TRACED])]);
  const out = await s.run({ brief: BRIEF });
  assert.deepEqual(out.problems, []);
  assert.match(s.calls.judge[0]!, /## Claims about the company[\s\S]*Your invoice checks[\s\S]*brief\/1[\s\S]*reviewing low scores/);
});

test("a letter without a brief is accepted", async (t) => {
  const s = setupFromBase(t, [GOOD]);
  assert.deepEqual((await s.run({ brief: [] })).problems, []);
  assert.doesNotMatch(s.calls.judge[0]!, /## Claims about the company/);
});

test("the brief is kept with the application's files", async (t) => {
  const kit = await tailoringCore(t, { batch: 1 });
  const task = (await kit.give("next_task"))["task"];
  const recorded = await kit.give("record_job_posting", { task_id: task.id, front_matter: { ...FRONT_MATTER, must_haves: ["Python experience"] } });
  await kit.give("record_company_brief", { task_id: task.id, points: [{ about: "company", text: "Acme builds Orbit.", source: "https://acme.example/about" }] });
  const file = join(kit.data, recorded["path"], "..", "company_brief.json");
  assert.match(readFileSync(file, "utf8"), /Orbit[\s\S]*acme\.example\/about/);
});

test("browsing for the brief stops at the page budget", async (t) => {
  const kit = await tailoringCore(t, { batch: 1 });
  setSetting(kit.data, "pipeline.research.pages", 2);
  const task = (await kit.give("next_task"))["task"];
  assert.deepEqual([task.kind, task.research], ["tailor", { pages: 2, minutes: 5 }]);
  const go = () => kit.core.submitClick("browser_navigate", { url: "https://acme.example/about" }, { url: null, label: null, signIn: false });
  assert.equal(go(), null);
  assert.equal(go(), null);
  assert.match(go() ?? "", /research budget[\s\S]*record_company_brief/);
});

test("a new tab opened on an address counts as a page too", async (t) => {
  const kit = await tailoringCore(t, { batch: 1 });
  setSetting(kit.data, "pipeline.research.pages", 1);
  await kit.give("next_task");
  const call = (name: string, args: Record<string, unknown>) => kit.core.submitClick(name, args, { url: null, label: null, signIn: false });
  assert.equal(call("browser_tabs", { action: "list" }), null);
  assert.equal(call("browser_tabs", { action: "new", url: "https://acme.example/about" }), null);
  assert.match(call("browser_tabs", { action: "new", url: "https://acme.example/blog" }) ?? "", /research budget/);
  assert.match(call("browser_navigate", { url: "https://acme.example/blog" }) ?? "", /research budget/);
});

test("and at the time budget", async (t) => {
  const kit = await tailoringCore(t, { batch: 1 });
  await kit.give("next_task");
  const go = () => kit.core.submitClick("browser_navigate", { url: "https://acme.example/about" }, { url: null, label: null, signIn: false });
  assert.equal(go(), null);
  kit.pass(6);
  assert.match(go() ?? "", /research budget/);
});
