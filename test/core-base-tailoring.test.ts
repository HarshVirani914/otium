// Tailoring on the real service once a base CV is approved: the job's CV holds the base's own
// lines in the writer's order, the letter carries the logistics paragraph code wrote, the
// keywords are recorded on the job, and a failed check parks the job with its reasons. Needs
// Chromium and poppler for the real build.

import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { parse, stringify } from "yaml";

import { CV_SCRIPT } from "../src/tailoring/cv.ts";
import { setSetting } from "./core-apply-kit.ts";
import { startCore, type Surface } from "./core-kit.ts";
import { FRONT_MATTER } from "./core-tasks-kit.ts";
import { NOW, SEARCH } from "./fixture-boards.ts";
import { FixtureServer } from "./fixture-server.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;
const BULLET = "Built a tool that reads delivery notes and fills the shipment form.";

const DRAFT = {
  headline: "AI engineer",
  summary: "Builds LLM tools that dispatchers use every day.",
  experience: [{ ref: "experience:northwind_dev", bullets: [{ text: BULLET, from: "experience:northwind_dev" }] }],
  skills: ["Python"],
};

const SELECTION = {
  base: "ai-engineer",
  headline: "AI Engineer",
  summary: "Builds LLM tools that dispatchers use every day.",
  sections: [{ ref: "experience:northwind_dev", bullets: ["b1"] }],
  skills: ["Python"],
  letter: { salutation: "Dear Hiring Team,", paragraphs: ["I built a tool that reads delivery notes and fills the shipment form."], closing: "Kind regards" },
};

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

/** One job's application built from an approved base; `selection` is what the stand-in writer chooses, `judged` what the judge answers. */
async function built(t: TestContext, selection: object, judged: object = { problems: [] }) {
  const dir = mkdtempSync(join(tmpdir(), "otium-base-tailoring-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "model.sh");
  const sent = `${command}.sent`;
  const reply = (body: object) => `cat <<'ANSWER'\n${JSON.stringify(body)}\nANSWER`;
  writeFileSync(
    command,
    `#!/bin/bash\nin=$(cat)\ncase "$in" in\n"You write the base CV"*)\n${reply(DRAFT)}\n;;\n"You check a job application"*)\nprintf '%s' "$in" > "${sent}.judge"\n${reply(judged)}\n;;\n*)\nprintf '%s' "$in" > "${sent}"\n${reply(selection)}\n;;\nesac\n`,
  );
  chmodSync(command, 0o755);
  const greenhouse = new FixtureServer();
  const env = { AUTOPILOT_GREENHOUSE_API: `${await greenhouse.start()}/v1`, AUTOPILOT_NOW: NOW, AUTOPILOT_CV_SCRIPT: CV_SCRIPT, AUTOPILOT_CLAUDE_COMMAND: command, AUTOPILOT_TAILORING_MODE: "writer" };
  t.after(async () => {
    greenhouse.reset();
    await greenhouse.stop();
  });
  const search = stringify({ ...(parse(readFileSync(SEARCH, "utf8")) as Record<string, unknown>), sources: [{ system: "greenhouse", board: "scored" }], batch_size: 1 });
  const { mcp, cli, http, data } = await startCore(t, {
    env,
    search,
    seed: (to) => {
      for (const folder of ["library", "config"]) cpSync(join(EXAMPLE, folder), join(to, folder), { recursive: true });
    },
  });
  setSetting(data, "models.judge", "claude");
  await done(cli, "import_stories", { folder: EXAMPLE });
  const drafted = (await done(mcp, "draft_base_cvs", { families: [{ name: "AI engineer", titles: ["AI Engineer"] }] }))["drafts"][0];
  await done(http, "approve_base_cv", { id: drafted.id, version: drafted.version });
  await done(mcp, "start_run");
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) {
    const sourcing = (await done(mcp, "get_status"))["sourcing"];
    if (sourcing && sourcing.state !== "sourcing") break;
  }
  const task = (await done(mcp, "next_task"))["task"];
  const on = (name: string, input: Record<string, unknown> = {}) => done(mcp, name, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: FRONT_MATTER });
  await on("run_cv", { command: "fit" });
  const file = (name: string) => join(data, task.folder, name);
  const rows = readFileSync(file("fit.md"), "utf8");
  const judgements = FRONT_MATTER.must_haves.filter((m) => rows.includes(m)).map((must) => ({ must, status: "have", evidence: "profile" }));
  await on("record_fit", { judgements, verdict: "apply", reason: "fits" });
  const chain = await on("build_application");
  const written = (await on("report_task", { outcome: "done" }))["stages"].at(-1).produced.written;
  return { file, written, chain, sent: () => readFileSync(sent, "utf8"), judge: () => readFileSync(`${sent}.judge`, "utf8") };
}

test("with an approved base, the CV holds the base's lines and the letter the logistics paragraph code wrote", async (t) => {
  const { file, written, chain, sent, judge } = await built(t, SELECTION);
  assert.equal(chain["ok"], true, JSON.stringify(chain["steps"]));
  assert.ok(existsSync(file("cv.pdf")) && existsSync(file("cover-letter.pdf")));
  assert.match(readFileSync(file("cv.html"), "utf8"), /reads delivery notes and fills the shipment form/);
  assert.match(readFileSync(file("cover-letter.html"), "utf8"), /I can work|I can start/, "the paragraph code wrote");
  assert.match(sent(), /Base "ai-engineer"/);
  assert.doesNotMatch(sent(), /Musterstraße/);
  assert.match(judge(), /delivery notes/);
  assert.deepEqual(written.checks.flatMap((c: any) => c.failures), []);
  assert.deepEqual([written.base.id, written.base.version], ["ai-engineer", 1]);
  assert.ok(Array.isArray(written.keywords.asked) && Array.isArray(written.keywords.found));
});

test("a bullet the base does not hold parks the job with the reason, after one rewrite", async (t) => {
  const { written } = await built(t, { ...SELECTION, sections: [{ ref: "experience:northwind_dev", bullets: ["b1", "b77"] }] });
  const failures = written.checks.flatMap((c: any) => c.failures).join("\n");
  assert.match(failures, /b77/);
});

test("a problem the judge finds that the rewrite does not fix is for the user", async (t) => {
  const { written } = await built(t, SELECTION, { problems: ["“Builds LLM tools”: the base does not say tools"] });
  assert.match(written.checks.flatMap((c: any) => c.failures).join("\n"), /the base does not say tools/);
});
