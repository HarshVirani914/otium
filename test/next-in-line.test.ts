// What Autopilot would apply to next: the same jobs in the same order as it then takes them, shown
// before it is switched on, with the scores the lowest match is chosen by.

import assert from "node:assert/strict";
import { test } from "node:test";

import { autopilotKit } from "./autopilot-kit.ts";

const STUDENT = { title: "Working Student Machine Learning" };
const companies = (line: any): string[] => line.jobs.map((j: any) => j.company);

test("the jobs next in line are the ones Autopilot then takes, in that order", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.at_a_time": 1 } });
  kit.find({ company: "Older AG", postedAt: "2026-10-25T08:00:00.000Z" }, { company: "Fresh AG" }, { company: "Weak GmbH", weak: true });
  const line = await kit.give("next_in_line");
  assert.deepEqual(companies(line).slice(0, 2), ["Fresh AG", "Older AG"]);
  assert.ok(line.jobs.every((j: any) => /^found-\d+$/.test(j.id) && j.title && j.search), JSON.stringify(line.jobs));
  await kit.give("set_autopilot", { on: true, reason: "go" });
  assert.deepEqual((await kit.work()).slice(0, 2), companies(line).slice(0, 2));
  assert.deepEqual(companies(await kit.give("next_in_line")), []);
});

test("a job below the lowest match is counted and not in line", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.min_score": 0.7 } });
  kit.find({}, { weak: true, company: "Weak GmbH" });
  const line = await kit.give("next_in_line");
  assert.deepEqual(companies(line), ["Firm 1"]);
  assert.deepEqual([line.scores.length, line.scores.filter((s: number) => s >= 0.7).length], [2, 1]);
});

test("a skipped job, a role already applied to and one of a show-only search are not in line", async (t) => {
  const kit = await autopilotKit(t, { searches: { "working-student": { mode: "show" } } });
  kit.find({ company: "Known AG" }, { company: "Skipped AG" }, { ...STUDENT, company: "Shown AG" }, { company: "Next AG" });
  await kit.give("add_application", { company: "Known AG", role: "Machine Learning Engineer", url: "https://example.com/1", status: "Applied" });
  const skipped = (await kit.give("next_in_line")).jobs.find((j: any) => j.company === "Skipped AG");
  await kit.give("hide_found_job", { id: skipped.id, hidden: true });
  const line = await kit.give("next_in_line");
  assert.deepEqual([companies(line), line.scores.length], [["Next AG"], 1]);
  await kit.give("hide_found_job", { id: skipped.id, hidden: false });
  assert.deepEqual(companies(await kit.give("next_in_line")).sort(), ["Next AG", "Skipped AG"]);
});

test("a search with a share left goes before a better job of one whose share is used", async (t) => {
  const kit = await autopilotKit(t, { set: { "pipeline.autopilot.daily": 2 }, searches: { "ai-engineer": { dailyShare: 1 }, "working-student": { dailyShare: 1 } } });
  kit.find({ company: "First AG" }, { company: "Second AG" }, { ...STUDENT, company: "Student AG", postedAt: "2026-10-25T08:00:00.000Z" });
  const line = companies(await kit.give("next_in_line"));
  assert.equal(line.length, 3);
  assert.equal(line[1], "Student AG", line.join());
});

test("without a profile or a search that applies, nothing is in line", async (t) => {
  const kit = await autopilotKit(t, { searches: { "ai-engineer": { mode: "show" }, "working-student": { mode: "show" } } });
  kit.find({});
  assert.deepEqual(await kit.give("next_in_line"), { jobs: [], scores: [] });
});
