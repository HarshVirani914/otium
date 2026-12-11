// Tailoring once the user has a saved profile, on the real service with the real build (it needs
// Chromium and poppler): a stand-in model writes both documents and reads them back.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { parse, stringify } from "yaml";

import { CV_SCRIPT } from "../src/tailoring/cv.ts";
import { startCore, type Surface } from "./core-kit.ts";
import { FRONT_MATTER } from "./core-tasks-kit.ts";
import { NOW, SEARCH } from "./fixture-boards.ts";
import { FixtureServer } from "./fixture-server.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;

const DOCUMENTS = {
  headline: "Software developer for LLM tools",
  summary: "Builds LLM tools that dispatchers use every day.",
  entries: [{ id: "job1", bullets: ["Built a tool that reads delivery notes and fills the shipment form."] }],
  skills: [{ group: "Languages", items: ["Python", "Cobol"] }],
  letter: { salutation: "Dear Hiring Team,", paragraphs: ["I built a tool that reads delivery notes.", "I led a team of 99 people."], closing: "Kind regards, Alex Muster" },
};

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

/** Builds one job's application, with `reading` as the second model call's answer. */
async function built(t: TestContext, reading: object) {
  const dir = mkdtempSync(join(tmpdir(), "otium-profile-writer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "model.sh");
  const sent = `${command}.sent`;
  writeFileSync(
    command,
    `#!/bin/bash\nin=$(cat)\nif [[ "$in" == "You check a job application"* ]]; then\ncat <<'ANSWER'\n${JSON.stringify(reading)}\nANSWER\nelse\nprintf '%s' "$in" > "${sent}"\ncat <<'ANSWER'\n${JSON.stringify(DOCUMENTS)}\nANSWER\nfi\n`,
  );
  chmodSync(command, 0o755);
  const greenhouse = new FixtureServer();
  const env = { AUTOPILOT_GREENHOUSE_API: `${await greenhouse.start()}/v1`, AUTOPILOT_NOW: NOW, AUTOPILOT_CV_SCRIPT: CV_SCRIPT, AUTOPILOT_CLAUDE_COMMAND: command, AUTOPILOT_TAILORING_MODE: "writer" };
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
  await done(cli, "import_stories", { folder: EXAMPLE });
  await done(cli, "import_profile");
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
  assert.equal(chain["ok"], true, JSON.stringify(chain["steps"]));
  const written = (await on("report_task", { outcome: "done" }))["stages"].at(-1).produced.written;
  return { file, written, prompt: readFileSync(sent, "utf8") };
}

test("with a saved profile, the CV and letter are written from it, and the second reading's fixes are applied", async (t) => {
  const { file, written, prompt } = await built(t, { fixes: [{ old: "I led a team of 99 people.", new: "I would be glad to talk." }], problems: [] });
  assert.ok(existsSync(file("cv.pdf")) && existsSync(file("cover-letter.pdf")));
  const cv = readFileSync(file("cv.html"), "utf8");
  assert.match(cv, /Builds LLM tools that dispatchers use every day/);
  // The employer is copied from the profile by code, and a skill it does not name is dropped.
  assert.match(cv, /Northwind/);
  assert.doesNotMatch(cv, /Cobol/);
  const letter = readFileSync(file("cover-letter.html"), "utf8");
  assert.match(letter, /I would be glad to talk/);
  assert.doesNotMatch(letter, /Kind regards, Alex Muster/);
  assert.doesNotMatch(letter, /99 people/);
  assert.match(prompt, /delivery note/i);
  assert.doesNotMatch(prompt, /Musterstraße/);
  assert.deepEqual(written.checks.flatMap((c: any) => c.failures), []);
});

test("a number the profile does not hold, left in after the second reading, is for the user", async (t) => {
  const { written } = await built(t, { fixes: [], problems: ["nothing backs leading a team"] });
  const failures = written.checks.flatMap((c: any) => c.failures).join("\n");
  assert.match(failures, /number 99 is not in your profile/);
  assert.match(failures, /nothing backs leading a team/);
});
