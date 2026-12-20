// The story cards an earlier Otium kept (read only until the base CVs replace stories) and
// what a CV command reads: the kept profile and cards, never the files in the data folder.
// The test gives commands and reads what they show and what the CV program sees.

import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { startCore, type Surface } from "./core-kit.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;
const STORY = "stories/northwind.yml";

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

test("the kept story cards are listed and read on every surface, and no file the user edits changes them", async (t) => {
  const { http, mcp, cli, data } = await startCore(t, { seed: (d) => cpSync(join(EXAMPLE, "stories"), join(d, "stories"), { recursive: true }) });
  const listed = (await done(mcp, "list_story_cards"))["cards"].map((c: any) => c.path);
  assert.deepEqual(listed, ["stories/northwind.yml", "stories/price-watch.yml", "stories/ticket-triage.yml"]);
  const card = await done(http, "get_story_card", { path: STORY });
  assert.equal(card["version"], 1);
  assert.equal((await done(cli, "get_story_card", { path: STORY }))["content"], card["content"]);
  assert.equal((await http.give("get_story_card", { path: "stories/none.yml" })).refused, "No story card is kept as stories/none.yml.");

  writeFileSync(join(data, STORY), `${card["content"]}note: edited by hand\n`);
  assert.equal((await done(mcp, "get_story_card", { path: STORY }))["content"], card["content"], "a file edited by hand changes nothing the runs read");
});

test("import_profile keeps the story cards of the data folder too, once, so the CV tools have them until stories go", async (t) => {
  const seed = (d: string): void => {
    cpSync(join(EXAMPLE, "stories"), join(d, "stories"), { recursive: true });
    cpSync(join(EXAMPLE, "profile"), join(d, "profile"), { recursive: true });
  };
  const { http, mcp, data } = await startCore(t, { seed, facts: false });
  assert.deepEqual(await done(mcp, "list_story_cards"), { cards: [] });
  await done(http, "import_profile");
  assert.deepEqual((await done(mcp, "list_story_cards"))["cards"].map((c: any) => c.path), ["stories/northwind.yml", "stories/price-watch.yml", "stories/ticket-triage.yml"]);
  assert.equal(readFileSync(join(data, STORY), "utf8"), readFileSync(join(EXAMPLE, STORY), "utf8"), "no file is written");
});

test("the fact commands are gone", async (t) => {
  const { http } = await startCore(t, {});
  for (const name of ["list_facts", "get_fact", "save_fact", "restore_fact", "import_facts", "export_facts"]) {
    assert.match((await http.give(name, {})).refused ?? "", /There is no command/, name);
  }
});

/** A tailor task over the example user data, whose profile and cards the kit has kept. */
async function tailoring(t: TestContext, cvScript: string) {
  const kit = await tailoringCore(t, { batch: 1, profile: "", env: { ...(cvScript ? { AUTOPILOT_CV_SCRIPT: cvScript } : {}) } });
  for (const folder of ["library", "config"]) cpSync(join(EXAMPLE, folder), join(kit.data, folder), { recursive: true });
  const task = (await kit.give("next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => kit.give(command, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: ["Python experience"] } });
  return { ...kit, task, on };
}

test("a CV command reads the kept profile and cards, whatever the files say now", async (t) => {
  const { on, data, task } = await tailoring(t, new URL("./fixtures/echo-cv.mjs", import.meta.url).pathname);
  const approved = readFileSync(join(EXAMPLE, STORY), "utf8");
  mkdirSync(join(data, "stories"), { recursive: true });
  writeFileSync(join(data, STORY), "id: northwind\nconfirmed: true\nwhat_i_did: unapproved\n");
  rmSync(join(data, "profile"), { recursive: true, force: true });
  const ran = await on("run_cv", { command: "fit" });
  assert.equal(ran["exitCode"], 0, ran["stderr"]);
  assert.ok(ran["stdout"].startsWith(approved), ran["stdout"].slice(0, 200));
  assert.ok(ran["stdout"].includes("Alex Muster"), "the profile the program reads is the kept one");
  assert.ok(!ran["stdout"].includes("unapproved"));
  assert.ok(existsSync(join(data, task.folder, "fit.md")), "what the command writes lands in the application folder");
});

test("the real fit check works from the kept profile", async (t) => {
  const { on, data, task } = await tailoring(t, "");
  const ran = await on("run_cv", { command: "fit" });
  assert.equal(ran["exitCode"], 0, ran["stderr"]);
  assert.match(readFileSync(join(data, task.folder, "fit.md"), "utf8"), /## Must-haves/);
});
