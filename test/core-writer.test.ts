// The two tailoring modes on the real service with the real CV commands (they need Chromium and
// poppler): `rules` selects the letter from the library, `writer` has a stand-in model write the
// documents from the profile. What the writer wrote is in core-profile-writer.test.ts.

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
import { fakeWriter } from "./fake-writer.ts";
import { NOW, SEARCH } from "./fixture-boards.ts";
import { FixtureServer } from "./fixture-server.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

/** A run with one selected job, its posting and fit recorded, ready to build. */
async function ready(t: TestContext, options: { mode?: string; stories?: boolean; script?: string; cv?: string; verdict?: string; review?: string; batch?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "otium-writer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const writer = fakeWriter(dir, options.script, options.cv, options.verdict, options.review);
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
  const search = stringify({ ...(parse(readFileSync(SEARCH, "utf8")) as Record<string, unknown>), sources: [{ system: "greenhouse", board: "scored" }], batch_size: options.batch ?? 1 });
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
  /** Takes the next job and brings it to where it can be built; every must-have given is judged met. */
  const take = async (musts = FRONT_MATTER.must_haves) => {
    const task = (await done(mcp, "next_task"))["task"];
    const on = (command: string, input: Record<string, unknown> = {}) => done(mcp, command, { task_id: task.id, ...input });
    const refusal = async (command: string, input: Record<string, unknown> = {}) => (await mcp.give(command, { task_id: task.id, ...input })).refused ?? "";
    await on("record_job_posting", { front_matter: { ...FRONT_MATTER, must_haves: musts } });
    const fit = await on("run_cv", { command: "fit" });
    assert.equal(fit["ok"], true, fit["stderr"]);
    const rows = readFileSync(join(data, task.folder, "fit.md"), "utf8");
    const judgements = musts.filter((m) => rows.includes(m)).map((must) => ({ must, status: "have", evidence: "stories/northwind.yml#what_i_did" }));
    await on("record_fit", { judgements, verdict: "apply", reason: "fits" });
    const file = (name: string) => join(data, task.folder, name);
    const tailored = async () => (await on("report_task", { outcome: "done" }))["stages"].at(-1).produced;
    return { task, on, refusal, file, tailored };
  };
  /** The job's record once the gate has decided about it. */
  const gated = async (jobId: string) => {
    for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) {
      const record = await done(mcp, "get_job", { job_id: jobId });
      const decision = record["stages"].find((s: any) => s.stage === "gated");
      if (decision) return { progress: record["progress"], decision: decision.produced };
    }
    assert.fail(`the gate never decided about ${jobId}`);
  };
  return { data, writer, take, gated, cli };
}

const chain = (result: Record<string, any>) => JSON.stringify(result["steps"]);

test("rules mode, the default: the letter comes from the library and no model is asked", async (t) => {
  const { take, writer } = await ready(t);
  const { on, file, tailored } = await take();
  const built = await on("build_application");
  assert.equal(built["ok"], true, chain(built));
  assert.match(readFileSync(file("cover-letter.content.yml"), "utf8"), /lib:/);
  assert.equal(writer.prompt(), null);
  assert.equal(existsSync(file("plan.md")), false);
  assert.equal("written" in (await tailored()), false);
});

test("writer mode: a model that fails stops the build with its reason, and no letter is left to send", async (t) => {
  const { take } = await ready(t, { mode: "writer", script: 'echo "Not logged in · Please run /login"; exit 1' });
  const { on, refusal, file } = await take();
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "select"]);
  assert.match(built["steps"][0].output, /The writer could not write the documents: Claude Code is not signed in/);
  assert.equal(existsSync(file("cover-letter.json")), false);
  assert.match(await refusal("report_task", { outcome: "done" }), /select failed/);
});
