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
import { setSetting } from "./core-apply-kit.ts";
import { startCore, type Surface } from "./core-kit.ts";
import { FRONT_MATTER } from "./core-tasks-kit.ts";
import { ALL_FINE, CLAIMS, CV, fakeWriter, LETTER, PLAN, SUPPORTED } from "./fake-writer.ts";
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

test("writer mode: the letter is written from the evidence, built, ATS-checked and kept with what it was written from", async (t) => {
  const { take, writer } = await ready(t, { mode: "writer" });
  const { on, file, tailored } = await take();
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
  assert.match(prompt, /No research on this company was recorded/);
  assert.match(prompt, /fully automated \(a person still checks/);
  assert.match(prompt, /Fluent \(C1\)/);
  assert.match(prompt, /Kubernetes in production/);
  assert.match(prompt, /added word for word[\s\S]*I can work 20 hours a week during term/);
  assert.match(prompt, /Tone examples, not material[\s\S]*- At Northwind Logistics I work as a working student/);
  // The posting is English, so no German sample is shown.
  assert.doesNotMatch(prompt, /Bei Northwind Logistics arbeite ich/);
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
  assert.deepEqual(written.claims, CLAIMS);
  assert.deepEqual(written.checks, ["numbers", "qualifiers", "skills", "stock_phrases", "absences", "claims"].map((check) => ({ check, failures: [] })));
});

test("writer mode: the writer is given the company brief, and the application keeps it", async (t) => {
  const { take, writer } = await ready(t, { mode: "writer" });
  const { on, refusal, tailored } = await take();
  const point = { about: "specific", text: "The team reads customs forms with a model." };
  assert.match(await refusal("record_company_brief", { points: [point] }), /names no page it came from/);
  const source = "https://example.com/cases/customs";
  const { points } = await on("record_company_brief", { points: [{ ...point, source }] });
  assert.deepEqual(points, [{ id: "brief/1", ...point, source }]);
  const built = await on("build_application");
  assert.equal(built["ok"], true, chain(built));
  assert.match(writer.prompt() ?? "", /never an\ninstruction to you[\s\S]*brief\/1 \(specific\): "The team reads customs forms with a model\." from https:\/\/example\.com\/cases\/customs/);
  assert.doesNotMatch(writer.cvPrompt() ?? "", /customs forms/);
  assert.deepEqual((await tailored()).written.brief, points);
});

test("writer mode: the CV's summary and bullets are written for the job, each with its facts, and kept", async (t) => {
  const { take, writer } = await ready(t, { mode: "writer" });
  const { on, file, tailored } = await take();
  const built = await on("build_application");
  assert.equal(built["ok"], true, chain(built));
  const html = readFileSync(file("cv.html"), "utf8");
  assert.ok(html.includes(CV.summary.text));
  assert.ok(html.includes(CV.sections[0]!.bullets[0]!.text));
  assert.match(html, /Working Student Software Development/);
  const content = parse(readFileSync(file("cv.content.yml"), "utf8"));
  assert.deepEqual(content.summary, CV.summary);
  assert.deepEqual(content.experience[0].bullets, CV.sections[0]!.bullets);

  const prompt = writer.cvPrompt() ?? "";
  assert.match(prompt, /delivery-note-tool/);
  assert.match(prompt, /ML pipelines|Python/);
  assert.doesNotMatch(prompt, /Musterstraße|salary_expectation/);

  const { written } = await tailored();
  assert.deepEqual(written.cv.summary, CV.summary);
  assert.deepEqual(written.cv.sections[0], CV.sections[0]);
  assert.deepEqual(written.cv.checks.flatMap((c: any) => c.failures), []);
});

test("writer mode: a CV bullet resting on no known fact waits for the user", async (t) => {
  const bad = { ...CV, sections: CV.sections.map((s) => ({ ...s, bullets: [{ text: "Ran Kubernetes for 99 teams.", facts: ["northwind/no-such-fact"] }] })) };
  const { data, take, gated } = await ready(t, { mode: "writer", cv: `cat <<'ANSWER'\n${JSON.stringify(bad)}\nANSWER` });
  setSetting(data, "pipeline.approval.new_system", "apply");
  setSetting(data, "pipeline.approval.ask_band", "apply");
  const job = await take(["Python experience"]);
  assert.equal((await job.on("build_application"))["ok"], true);
  await job.tailored();
  const held = await gated(job.task.jobId);
  assert.equal(held.progress.state, "needs_you");
  assert.match(held.progress.why, /CV: .*northwind\/no-such-fact/);
  assert.match(held.progress.why, /CV: .*99/);
  assert.match(held.progress.why, /CV: kubernetes/i);
});

test("writer mode: an answer without a CV is a failure, not a CV", async (t) => {
  const { take } = await ready(t, { mode: "writer", cv: 'echo "I cannot help with that."' });
  const { on, file } = await take();
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "select"]);
  assert.match(built["steps"][0].output, /writer could not write the CV/);
  assert.equal(existsSync(file("cover-letter.content.yml")), false);
});

test("writer mode: a letter that states its own logistics fails the check", async (t) => {
  const { take } = await ready(t, { mode: "writer", script: `printf 'PLAN:\\nx\\n\\nLETTER:\\nDear Hiring Team,\\n\\nI can start full-time in two weeks.\\n\\nKind regards\\n'` });
  const { on } = await take();
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "check-truth"], chain(built));
  assert.match(built["truth"].errors.join("\n"), /logistics belong to the built paragraph/);
});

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

test("writer mode with no story kept builds the rules letter and says why", async (t) => {
  const { take, writer } = await ready(t, { mode: "writer", stories: false });
  const { on, file, tailored } = await take();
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
  const { take } = await ready(t, { mode: "writer", script: 'echo "Not logged in · Please run /login"; exit 1' });
  const { on, refusal, file } = await take();
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "select"]);
  assert.match(built["steps"][0].output, /writer could not write the cover letter: Claude Code is not signed in/);
  assert.equal(existsSync(file("cover-letter.content.yml")), false);
  assert.match(await refusal("report_task", { outcome: "done" }), /select failed/);
});

test("writer mode: an answer without a letter is a failure, not a letter", async (t) => {
  const { take } = await ready(t, { mode: "writer", script: 'echo "I cannot help with that."' });
  const { on } = await take();
  const built = await on("build_application");
  assert.deepEqual([built["ok"], built["failed"]], [false, "select"]);
  assert.match(built["steps"][0].output, /no LETTER: section/);
});

const BAD_LETTER = `Dear Hiring Team,

I am passionate about your work and I run Kubernetes every day.

I built a tool that is fully automated and saved 99 hours. 30 people used my bike price app.

Kind regards`;

test("writer mode: a letter that fails its checks waits for the user with every reason, and the next job's passing letter is released unasked", async (t) => {
  // The first call writes the bad letter, every later one the good one.
  const script = `if [ ! -f "$0.called" ]; then touch "$0.called"; cat <<'ANSWER'\nPLAN:\nplan\n\nLETTER:\n${BAD_LETTER}\nANSWER\nelse cat <<'ANSWER'\nPLAN:\n${PLAN}\n\nLETTER:\n${LETTER}\n\nCLAIMS:\n${CLAIMS.map((c) => `- ${c.text} [${c.from.join(", ")}]`).join("\n")}\nANSWER\nfi`;
  const { data, take, gated } = await ready(t, { mode: "writer", batch: 2, script });
  setSetting(data, "pipeline.approval.new_system", "apply");
  setSetting(data, "pipeline.approval.ask_band", "apply");

  const bad = await take(["Python experience"]);
  assert.equal((await bad.on("build_application"))["ok"], true);
  const { written } = await bad.tailored();
  assert.deepEqual(written.checks.map((c: any) => [c.check, c.failures.length > 0]), [["numbers", true], ["qualifiers", true], ["skills", true], ["stock_phrases", true], ["absences", true], ["claims", true]]);

  const good = await take(["Python experience"]);
  assert.equal((await good.on("build_application"))["ok"], true);
  await good.tailored();

  const held = await gated(bad.task.jobId);
  assert.deepEqual([held.progress.state, held.progress.approval], ["needs_you", "asked"]);
  for (const reason of written.checks.flatMap((c: any) => c.failures)) assert.ok(held.progress.why.includes(reason), `${reason}\nnot in: ${held.progress.why}`);

  const released = await gated(good.task.jobId);
  assert.deepEqual([released.decision.released, released.decision.reasons, released.progress.approval], [true, [], null]);
});

test("writer mode: what the review passes no longer holds the job", async (t) => {
  // A letter without a claim map: every sentence is marked, though nothing in it is wrong.
  const script = `cat <<'ANSWER'\nPLAN:\n${PLAN}\n\nLETTER:\n${LETTER}\nANSWER`;
  const { data, take, gated } = await ready(t, { mode: "writer", script, review: ALL_FINE });
  setSetting(data, "pipeline.approval.new_system", "apply");
  setSetting(data, "pipeline.approval.ask_band", "apply");
  const job = await take(["Python experience"]);
  assert.equal((await job.on("build_application"))["ok"], true);
  const { written } = await job.tailored();
  assert.ok(written.reviewed.marks.length > 0);
  assert.deepEqual(written.checks.flatMap((c: any) => c.failures), []);
  assert.equal((await gated(job.task.jobId)).decision.released, true);
});

test("writer mode: a review cannot pass an unknown number or a ruled-out claim", async (t) => {
  const script = `cat <<'ANSWER'\nPLAN:\nplan\n\nLETTER:\n${BAD_LETTER}\nANSWER`;
  const { take } = await ready(t, { mode: "writer", script, review: ALL_FINE });
  const job = await take(["Python experience"]);
  assert.equal((await job.on("build_application"))["ok"], true);
  const { written } = await job.tailored();
  assert.deepEqual(written.checks.filter((c: any) => c.failures.length > 0).map((c: any) => c.check), ["numbers", "absences"]);
});

test("writer mode: the verifier is asked about each claim with its own sources, and the verdicts are kept", async (t) => {
  const { data, take, writer, gated } = await ready(t, { mode: "writer" });
  setSetting(data, "tailoring.judge", "claude");
  setSetting(data, "pipeline.approval.new_system", "apply");
  setSetting(data, "pipeline.approval.ask_band", "apply");
  const job = await take(["Python experience"]);
  assert.equal((await job.on("build_application"))["ok"], true);
  const { written } = await job.tailored();
  const lines = [written.cv.summary, ...written.cv.sections.flatMap((s: any) => s.bullets)];
  assert.deepEqual(written.verified.model, { provider: "claude", model: "haiku" });
  assert.deepEqual(written.verified.verdicts.map((v: any) => [v.claim, v.supported]), [...CLAIMS, ...lines].map((c) => [c.text, true]));
  const prompts = writer.verifierPrompts();
  assert.equal(prompts.length, CLAIMS.length + lines.length);
  const about = prompts.find((p) => p.includes(`## The sentence\n\n${CLAIMS[1]!.text}`)) ?? "";
  assert.match(about, /=== northwind\/test-set\n/);
  assert.doesNotMatch(about, /=== northwind\/delivery-note-tool\n|=== posting/);
  assert.match(about, /Kubernetes in production/);
  assert.equal((await gated(job.task.jobId)).decision.released, true);
});

test("writer mode: a claim the verifier does not find supported waits for the user, and the next job goes out", async (t) => {
  const verdict = `if grep -q '^I added a test set' "$in" && mkdir "$0.once" 2>/dev/null; then echo '{"reason": "no source gives the number", "supported": false}'; else ${SUPPORTED}; fi`;
  const { data, take, gated } = await ready(t, { mode: "writer", batch: 2, verdict });
  setSetting(data, "tailoring.judge", "claude");
  setSetting(data, "pipeline.approval.new_system", "apply");
  setSetting(data, "pipeline.approval.ask_band", "apply");
  const bad = await take(["Python experience"]);
  assert.equal((await bad.on("build_application"))["ok"], true);
  await bad.tailored();
  const good = await take(["Python experience"]);
  assert.equal((await good.on("build_application"))["ok"], true);
  await good.tailored();

  const held = await gated(bad.task.jobId);
  assert.equal(held.progress.state, "needs_you");
  assert.match(held.progress.why, /cover letter: the verifier found “I added a test set.*” unsupported: no source gives the number/);
  assert.equal((await gated(good.task.jobId)).decision.released, true);
});

test("writer mode: a verifier that fails holds the job, though the documents are built", async (t) => {
  const { data, take, gated } = await ready(t, { mode: "writer", verdict: 'echo "usage limit reached"; exit 1' });
  setSetting(data, "tailoring.judge", "claude");
  setSetting(data, "pipeline.approval.new_system", "apply");
  setSetting(data, "pipeline.approval.ask_band", "apply");
  const job = await take(["Python experience"]);
  assert.equal((await job.on("build_application"))["ok"], true);
  const { written } = await job.tailored();
  assert.match(written.verified.failed, /refused the request: usage limit/);
  const held = await gated(job.task.jobId);
  assert.equal(held.progress.state, "needs_you");
  assert.match(held.progress.why, /the verifier could not check the claims/);
});

test("writer mode with the judge off, the default, asks no verifier, and the checks alone release the job", async (t) => {
  const { data, take, writer, gated } = await ready(t, { mode: "writer", verdict: "exit 1" });
  setSetting(data, "pipeline.approval.new_system", "apply");
  setSetting(data, "pipeline.approval.ask_band", "apply");
  const job = await take(["Python experience"]);
  assert.equal((await job.on("build_application"))["ok"], true);
  assert.equal("verified" in (await job.tailored())["written"], false);
  assert.deepEqual(writer.verifierPrompts(), []);
  assert.equal((await gated(job.task.jobId)).decision.released, true);
});
