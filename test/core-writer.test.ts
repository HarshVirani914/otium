// The two tailoring modes on the real service with the real CV commands (they need Chromium and
// poppler): `rules` selects the letter from the library, `writer` has a stand-in model write it
// from the evidence store.

import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { parse, stringify } from "yaml";

import { CV_SCRIPT } from "../src/tailoring/cv.ts";
import { startCore, type Surface } from "./core-kit.ts";
import { FRONT_MATTER } from "./core-tasks-kit.ts";
import { fakeWriter, PLAN } from "./fake-writer.ts";
import { NOW, SEARCH } from "./fixture-boards.ts";
import { FixtureServer } from "./fixture-server.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

/** A run with one selected job, its posting and fit recorded, ready to build. */
async function ready(t: TestContext, options: { mode?: string; stories?: boolean; script?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "otium-writer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const writer = fakeWriter(dir, options.script);
  const greenhouse = new FixtureServer();
  const env = {
    AUTOPILOT_GREENHOUSE_API: `${await greenhouse.start()}/v1`,
    AUTOPILOT_NOW: NOW,
    // The harness defaults to the fake CV commands.
    AUTOPILOT_CV_SCRIPT: CV_SCRIPT,
    AUTOPILOT_CLAUDE_COMMAND: writer.command,
    ...(options.mode ? { AUTOPILOT_TAILORING_MODE: options.mode } : {}),
  };
  t.after(async () => {
    greenhouse.reset();
    await greenhouse.stop();
  });
  const search = stringify({ ...(parse(readFileSync(SEARCH, "utf8")) as Record<string, unknown>), sources: [{ system: "greenhouse", board: "scored" }], batch_size: 1 });
  const { mcp, cli, data } = await startCore(t, {
    env,
    search,
    seed: (to) => {
      for (const folder of ["library", "config"]) cpSync(join(EXAMPLE, folder), join(to, folder), { recursive: true });
    },
  });
  if (options.stories !== false) await done(cli, "import_stories", { folder: EXAMPLE });
  await done(mcp, "start_run");
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) {
    const sourcing = (await done(mcp, "get_status"))["sourcing"];
    if (sourcing && sourcing.state !== "sourcing") break;
  }
  const task = (await done(mcp, "next_task"))["task"];
  const on = (command: string, input: Record<string, unknown> = {}) => done(mcp, command, { task_id: task.id, ...input });
  const refusal = async (command: string, input: Record<string, unknown> = {}) => (await mcp.give(command, { task_id: task.id, ...input })).refused ?? "";
  await on("record_job_posting", { front_matter: FRONT_MATTER });
  const fit = await on("run_cv", { command: "fit" });
  assert.equal(fit["ok"], true, fit["stderr"]);
  const rows = readFileSync(join(data, task.folder, "fit.md"), "utf8");
  const judgements = FRONT_MATTER.must_haves.filter((m) => rows.includes(m)).map((must) => ({ must, status: "have", evidence: "stories/northwind.yml#what_i_did" }));
  await on("record_fit", { judgements, verdict: "apply", reason: "fits" });
  const file = (name: string) => join(data, task.folder, name);
  const tailored = async () => (await on("report_task", { outcome: "done" }))["stages"].at(-1).produced;
  return { data, task, on, refusal, file, tailored, writer };
}

const chain = (result: Record<string, any>) => JSON.stringify(result["steps"]);

test("writer mode: the letter is written from the evidence, built, ATS-checked and kept with what it was written from", async (t) => {
  const { on, file, tailored, writer } = await ready(t, { mode: "writer" });
  const built = await on("build_application");
  assert.equal(built["ok"], true, chain(built));
  assert.deepEqual(built["steps"].map((s: any) => s.command), ["select", "check-truth", "build", "ats-check"]);
  assert.ok(existsSync(file("cover-letter.pdf")));
  const html = readFileSync(file("cover-letter.html"), "utf8");
  assert.match(html, /Dear Hiring Team,/);
  assert.match(html, /I have not run Kubernetes in production yet/);
  assert.match(html, /I can work 20 hours a week during term/);
  assert.match(readFileSync(file("cover-letter.content.yml"), "utf8"), /logistics: true/);
  assert.match(readFileSync(file("plan.md"), "utf8"), /Through-line/);

  const prompt = writer.prompt() ?? "";
  assert.match(prompt, /delivery-note-tool/);
  assert.match(prompt, /fully automated \(a person still checks/);
  assert.match(prompt, /Fluent \(C1\)/);
  assert.match(prompt, /Kubernetes in production/);
  assert.match(prompt, /added word for word[\s\S]*I can work 20 hours a week during term/);
  // The form-only details (address, salary) never reach the model.
  assert.doesNotMatch(prompt, /Musterstraße|salary_expectation/);

  const { written } = await tailored();
  assert.equal(written.by, "writer");
  assert.deepEqual(written.model, { provider: "claude", model: "sonnet" });
  assert.equal(written.plan, PLAN);
  assert.match(written.letter, /^Dear Hiring Team,\n\nYour team builds ML pipelines[\s\S]*I can start on [\s\S]*Kind regards$/);
  assert.equal(written.profileVersion, 1);
  assert.deepEqual(written.stories.map((s: any) => [s.id, s.version]), [["northwind", 1], ["price-watch", 1], ["ticket-triage", 1]]);
  assert.deepEqual(written.stories[0].facts, ["delivery-note-tool", "fields-checked", "person-checks", "test-set", "test-set-size", "less-typing", "regressions-caught"]);
});

test("writer mode: a letter that states its own logistics fails the check", async (t) => {
  const { on } = await ready(t, { mode: "writer", script: `printf 'PLAN:\\nx\\n\\nLETTER:\\nDear Hiring Team,\\n\\nI can start full-time in two weeks.\\n\\nKind regards\\n'` });
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "check-truth"], chain(built));
  assert.match(built["truth"].errors.join("\n"), /logistics belong to the built paragraph/);
});

test("rules mode, the default: the letter comes from the library and no model is asked", async (t) => {
  const { on, file, tailored, writer } = await ready(t);
  const built = await on("build_application");
  assert.equal(built["ok"], true, chain(built));
  assert.match(readFileSync(file("cover-letter.content.yml"), "utf8"), /lib:/);
  assert.equal(writer.prompt(), null);
  assert.equal(existsSync(file("plan.md")), false);
  assert.equal("written" in (await tailored()), false);
});

test("writer mode with no story kept builds the rules letter and says why", async (t) => {
  const { on, file, tailored, writer } = await ready(t, { mode: "writer", stories: false });
  const selected = await on("run_cv", { command: "select" });
  assert.equal(selected["ok"], true, selected["stderr"]);
  assert.match(selected["stdout"], /rules letter: no story is kept/);
  const built = await on("build_application");
  assert.equal(built["ok"], true, chain(built));
  assert.match(readFileSync(file("cover-letter.content.yml"), "utf8"), /lib:/);
  assert.equal(writer.prompt(), null);
  const { written } = await tailored();
  assert.equal(written.by, "rules");
  assert.match(written.reason, /no story is kept/);
});

test("writer mode: a model that fails stops the build with its reason, and no letter is left to send", async (t) => {
  const { on, refusal, file } = await ready(t, { mode: "writer", script: 'echo "Not logged in · Please run /login"; exit 1' });
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "select"]);
  assert.match(built["steps"][0].output, /writer could not write the cover letter: Claude Code is not signed in/);
  assert.equal(existsSync(file("cover-letter.content.yml")), false);
  assert.match(await refusal("report_task", { outcome: "done" }), /select failed/);
});

test("writer mode: an answer without a letter is a failure, not a letter", async (t) => {
  const { on } = await ready(t, { mode: "writer", script: 'echo "I cannot help with that."' });
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "select"]);
  assert.match(built["steps"][0].output, /no LETTER: section/);
});
