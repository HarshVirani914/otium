// Tailor on its own: a posting in, a CV and a cover letter out, over a database with no run, no
// agent and no saved search. Driven through the commands, with a stand-in writer and judge; the
// pipeline's own work writes the documents. One test builds real PDFs with Chromium.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { parse } from "yaml";

import { openCore, type Core } from "../src/core/core.ts";
import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { keptProfile, saveProfile } from "../src/profile/store.ts";
import { takeFound } from "../src/search/job-list.ts";
import { Settings } from "../src/settings/store.ts";
import { readPosting } from "../src/tailoring/read-posting.ts";
import { BASE_LINE, seedApprovedBase } from "./approved-base.ts";
import { FAKE_CV } from "./core-apply-kit.ts";
import { makeReady } from "./core-kit.ts";
import { FRONT_MATTER, tailoringCore } from "./core-tasks-kit.ts";
import { NOW } from "./fixture-boards.ts";

const TEXT = `We build tools for dispatchers and we are looking for you to join our team.

Location: Hamburg, Germany (hybrid)

Your tasks:
- Build services in Python
- Talk to the users of our tools

Your profile:
- Experience with Python
- Fluent German and English
- Kubernetes is a plus

What we offer
- 30 days of holiday
- 40 hours per week`;
const POSTING = { company: "Acme GmbH", title: "AI Engineer (m/w/d)", text: TEXT };

/** A model command that keeps what it is sent, and answers as the writer and the judge. */
function model(dir: string, data: string, options: { problems?: string[]; judge?: string } = {}) {
  const db = openCoreDatabase(data);
  const ref = `experience:${keptProfile(db)!.profile.experience[0]!.id}`;
  db.close();
  const answer = { base: "ai-engineer", headline: "AI Engineer", summary: "Builds tools in Python.", sections: [{ ref, bullets: ["b1"] }], skills: ["Python"], letter: { salutation: "Dear Hiring Team,", paragraphs: [BASE_LINE], closing: "Kind regards" } };
  const command = join(dir, "model.sh");
  const sent = join(dir, "sent");
  const judge = options.judge ?? `echo '${JSON.stringify({ problems: options.problems ?? [] })}'`;
  writeFileSync(command, `#!/bin/bash\nin=$(cat)\nn=$(ls "${dir}" | grep -c '^sent\\.' )\ncase "$in" in\n"You check a job application"*)\nprintf '%s' "$in" > "${sent}.$n.judge"\n${judge}\n;;\n*)\nprintf '%s' "$in" > "${sent}.$n.writer"\ncat <<'ANSWER'\n${JSON.stringify(answer)}\nANSWER\n;;\nesac\n`);
  chmodSync(command, 0o755);
  const prompts = (of: "writer" | "judge") => readdirSync(dir).filter((f) => f.endsWith(`.${of}`)).sort((a, b) => Number(a.split(".")[1]) - Number(b.split(".")[1])).map((f) => readFileSync(join(dir, f), "utf8"));
  return { command, prompts };
}

interface Options { base?: boolean; writer?: string; env?: Record<string, string>; problems?: string[]; judge?: string }

async function alone(t: TestContext, options: Options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "otium-alone-"));
  const data = join(dir, "data");
  makeReady(data, false);
  // Nothing of Search or Apply is there: no saved search, no document, no run.
  const db = openCoreDatabase(data);
  transaction(db, () => {
    const { profile, version } = keptProfile(db)!;
    saveProfile({ db, who: "cli", reason: "no searches", at: NOW }, { ...profile, searches: [] }, version);
  });
  db.close();
  if (options.base !== false) seedApprovedBase(data);
  const { command, prompts } = model(dir, data, options);
  const env: Record<string, string> = { AUTOPILOT_DATA: data, AUTOPILOT_CV_SCRIPT: FAKE_CV, AUTOPILOT_CLAUDE_COMMAND: options.writer ?? command, ...options.env };
  const open = (): Core => openCore(data, () => new Date(NOW), { env, stateDb: join(dir, "state.db") });
  let core = open();
  t.after(() => {
    core.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const give = (name: string, input: Record<string, unknown> = {}): Promise<any> => core.give(name, input, "cli");
  return {
    data,
    prompts,
    give,
    env,
    /** Lets the pipeline work until the documents are neither waiting nor being written. */
    async settled(id: string): Promise<any> {
      const halt = core.orchestrate(20);
      try {
        for (const end = Date.now() + 60_000; Date.now() < end; await sleep(20)) {
          const { made } = await give("get_made_documents", { id });
          if (made.state !== "waiting" && made.state !== "writing") return made;
        }
        throw new Error(`${id} was not written in time`);
      } finally {
        await halt();
      }
    },
    reopen() {
      core.close();
      core = open();
    },
  };
}

test("a pasted posting gives a CV and a letter, with what they were written from", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("make_documents", { posting: POSTING });
  assert.equal((await kit.give("get_made_documents", { id })).made.state, "waiting");
  const made = await kit.settled(id);
  assert.equal(made.state, "ready", JSON.stringify(made));
  assert.deepEqual(made.files.map((f: any) => f.file), ["cv.pdf", "cover-letter.pdf"]);
  assert.deepEqual(made.base, { id: "ai-engineer", version: 1 });
  assert.ok(made.keywords.found.includes("Python"), JSON.stringify(made.keywords));
  assert.deepEqual(made.problems, []);
  assert.deepEqual([made.company, made.title, made.job], ["Acme GmbH", "AI Engineer (m/w/d)", null]);
  const { content } = await kit.give("get_made_document", { id, file: "cv.pdf" });
  assert.match(Buffer.from(content, "base64").toString("latin1"), /^%PDF/);
  assert.deepEqual((await kit.give("list_made_documents")).made.map((m: any) => m.id), [id]);
  assert.equal((await kit.give("list_ledger")).jobs.length, 0, "nothing is applied to");
});

test("the real build gives both PDFs", async (t) => {
  const kit = await alone(t, { env: { AUTOPILOT_CV_SCRIPT: new URL("../src/cv/main.ts", import.meta.url).pathname } });
  const { id } = await kit.give("make_documents", { posting: POSTING });
  const made = await kit.settled(id);
  assert.equal(made.state, "ready", JSON.stringify(made));
  assert.deepEqual(made.files.map((f: any) => f.file), ["cv.pdf", "cover-letter.pdf"]);
  assert.ok(made.files.every((f: any) => f.bytes > 5000), JSON.stringify(made.files));
});

test("without a letter only the CV is written", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("make_documents", { posting: POSTING, letter: false });
  await kit.settled(id);
  assert.match(kit.prompts("writer")[0]!, /takes no cover letter/);
});

test("it says what the posting did not state, and takes what the user says over what it reads", async (t) => {
  const kit = await alone(t);
  const read = (await kit.settled((await kit.give("make_documents", { posting: { ...POSTING, text: "Come and work with us." } })).id)).read;
  assert.deepEqual(read, { place: null, work_mode: null, kind: "full-time", language: null, hours_per_week: null, must_haves: 0 });
  const told = (await kit.settled((await kit.give("make_documents", { posting: { ...POSTING, place: "Bremen", kind: "internship" } })).id)).read;
  assert.deepEqual(told, { place: "Bremen", work_mode: "hybrid", kind: "internship", language: "en", hours_per_week: 40, must_haves: 2 });
});

test("code reads the facts, the tasks and the must-haves of a posting in either language", () => {
  const en = readPosting(POSTING);
  assert.deepEqual([en.city, en.work_mode, en.role_type, en.hours_per_week, en.posting_language, en.german_required], ["Hamburg", "hybrid", "full-time", 40, "en", "C1"]);
  assert.deepEqual(en.must_haves, ["Experience with Python", "Fluent German and English"]);
  assert.deepEqual(en.nice_to_haves, ["Kubernetes is a plus"]);
  assert.deepEqual(en.responsibilities, ["Build services in Python", "Talk to the users of our tools"]);
  const de = readPosting({ company: "Acme GmbH", title: "Werkstudent KI (m/w/d)", text: "Wir sind ein Team und suchen dich für unsere Plattform.\nArbeitsort: München\n\nDeine Aufgaben\n• Du baust Dienste mit Python\n\nDas bringst du mit\n• Erfahrung mit Python\n• Docker ist von Vorteil\n\nDas bieten wir\n• 20 Stunden pro Woche" });
  assert.deepEqual([de.city, de.work_mode, de.role_type, de.hours_per_week, de.posting_language], ["München", "unknown", "werkstudent", 20, "de"]);
  assert.deepEqual([de.must_haves, de.nice_to_haves, de.responsibilities], [["Erfahrung mit Python"], ["Docker ist von Vorteil"], ["Du baust Dienste mit Python"]]);
});

test("a refusal names the missing base CV, the missing writer, or both, and nothing is kept", async (t) => {
  const noBase = await alone(t, { base: false });
  await assert.rejects(noBase.give("make_documents", { posting: POSTING }), (e: Error) => /base CV/.test(e.message) && !/writer/i.test(e.message));
  const noWriter = await alone(t, { writer: "/nowhere/claude" });
  await assert.rejects(noWriter.give("make_documents", { posting: POSTING }), (e: Error) => /writer/i.test(e.message) && /Claude Code/.test(e.message) && !/base CV/.test(e.message));
  const neither = await alone(t, { base: false, writer: "/nowhere/claude" });
  await assert.rejects(neither.give("make_documents", { posting: POSTING }), (e: Error) => /writer/i.test(e.message) && /base CV/.test(e.message));
  assert.deepEqual((await neither.give("list_made_documents")).made, []);
});

test("an automatic application and this command send the writer the same prompt for the same posting", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "otium-same-prompt-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env: Record<string, string> = { AUTOPILOT_CV_SCRIPT: FAKE_CV };
  const kit = await tailoringCore(t, { batch: 1, env });
  const { command, prompts } = model(dir, kit.data);
  kit.env["AUTOPILOT_CLAUDE_COMMAND"] = command;
  const task = (await kit.give("next_task"))["task"];

  const { id } = await kit.give("make_documents", { posting: { company: task.company, title: task.title, text: task.description, url: task.url, place: task.location } }, "cli");
  const halt = kit.orchestrate();
  for (const end = Date.now() + 20_000; Date.now() < end && (await kit.give("get_made_documents", { id }))["made"].state !== "ready"; ) await sleep(20);
  await halt();
  const { folder } = (await kit.give("get_made_documents", { id }))["made"];
  const front = parse(/^---\n([\s\S]*?)\n---/.exec(readFileSync(join(kit.data, folder, "job_posting.md"), "utf8"))![1]!) as Record<string, unknown>;

  // The agent reads the posting as the code did, so that only the way to the writer differs.
  const read = Object.fromEntries(Object.keys(FRONT_MATTER).map((k) => [k, front[k]]));
  const on = (name: string, input: Record<string, unknown> = {}) => kit.give(name, { task_id: task.id, ...input });
  await on("record_job_posting", { front_matter: read });
  await on("run_cv", { command: "fit" });
  await on("record_fit", { judgements: [], verdict: "apply", reason: "fits" });
  await on("build_application");
  const [mine, automatic] = prompts("writer");
  assert.ok(mine && automatic);
  assert.equal(automatic, mine);
  assert.equal(prompts("judge")[1], prompts("judge")[0]);
});

/** Puts one posting into the job list; only a source can, and no test reads a live one. */
function found(data: string): void {
  const db = openCoreDatabase(data);
  try {
    transaction(db, () =>
      takeFound(db, { postings: [{ id: "a1", source: "greenhouse", sourceId: "1", board: "acme", company: "Acme GmbH", title: "AI Engineer", location: "Hamburg", description: TEXT, postedAt: NOW, applyUrl: "https://jobs.example/1", contentHash: "h" }], complete: null }, NOW),
    );
  } finally {
    db.close();
  }
}

test("a job of the list is written for from its own text, and its documents are found by the job", async (t) => {
  const kit = await alone(t);
  found(kit.data);
  const [job] = (await kit.give("search_jobs", {})).jobs;
  await assert.rejects(kit.give("make_documents", { job: "found-99" }), /no job found-99/);
  await assert.rejects(kit.give("make_documents", { job: job.id, posting: POSTING }), /either/);
  await assert.rejects(kit.give("make_documents", {}), /either/);
  const { id } = await kit.give("make_documents", { job: job.id });
  await assert.rejects(kit.give("make_documents", { job: job.id }), new RegExp(`${id}.*make_documents_again`));
  const made = await kit.settled(id);
  assert.deepEqual([made.job, made.title, made.url, made.read.place], [job.id, "AI Engineer", "https://jobs.example/1", "Hamburg"]);
  assert.deepEqual((await kit.give("list_made_documents", { job: job.id })).made.map((m: any) => m.id), [id]);
  assert.match(kit.prompts("writer")[0]!, /We build tools for dispatchers/);
});

test("made again they replace the old ones, and a failure leaves the old ones in place", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("make_documents", { posting: POSTING });
  const first = await kit.settled(id);
  await kit.give("make_documents_again", { id });
  await assert.rejects(kit.give("make_documents_again", { id }), /already/);
  await assert.rejects(kit.give("remove_made_documents", { id }), /being written|waiting/);
  const second = await kit.settled(id);
  assert.notEqual(second.folder, first.folder);
  assert.equal(existsSync(join(kit.data, first.folder)), false);

  writeFileSync(kit.env["AUTOPILOT_CLAUDE_COMMAND"]!, "#!/bin/bash\necho 'the service is down'; exit 1\n");
  await kit.give("make_documents_again", { id });
  const third = await kit.settled(id);
  assert.equal(third.state, "ready");
  assert.match(third.failure, /writer/);
  assert.deepEqual([third.folder, third.files.length], [second.folder, 2]);
  assert.deepEqual(readdirSync(join(kit.data, "tailored")), [second.folder.split("/")[1]]);
});

test("a first try that fails says why and keeps no documents", async (t) => {
  const kit = await alone(t);
  writeFileSync(kit.env["AUTOPILOT_CLAUDE_COMMAND"]!, "#!/bin/bash\necho 'the service is down'; exit 1\n");
  const made = await kit.settled((await kit.give("make_documents", { posting: POSTING })).id);
  assert.deepEqual([made.state, made.files], ["failed", []]);
  assert.match(made.failure, /writer/);
});

test("removing them deletes the files, and the job stays in the list", async (t) => {
  const kit = await alone(t);
  found(kit.data);
  const [job] = (await kit.give("search_jobs", {})).jobs;
  const { id } = await kit.give("make_documents", { job: job.id });
  const { folder } = await kit.settled(id);
  await kit.give("remove_made_documents", { id });
  assert.equal(existsSync(join(kit.data, folder)), false);
  await assert.rejects(kit.give("get_made_documents", { id }), /no documents/);
  assert.equal((await kit.give("search_jobs", {})).total, 1);
});

test("documents asked for by mistake can be taken back while they are first written, and nothing of them stays", async (t) => {
  const kit = await alone(t);
  found(kit.data);
  const [job] = (await kit.give("search_jobs", {})).jobs;
  const command = kit.env["AUTOPILOT_CLAUDE_COMMAND"]!;
  const quick = readFileSync(command, "utf8");
  const started = join(kit.data, "..", "started");
  const go = join(kit.data, "..", "go");
  writeFileSync(command, quick.replace("\n", `\ntouch "${started}"; until [ -e "${go}" ]; do sleep 0.05; done\n`));
  const { id } = await kit.give("make_documents", { job: job.id });
  const other = (await kit.give("make_documents", { posting: POSTING })).id;
  const working = kit.settled(other);
  let again: string;
  try {
    for (let i = 0; i < 200 && !existsSync(started); i++) await sleep(25);
    assert.equal((await kit.give("get_made_documents", { id })).made.state, "writing");
    await kit.give("remove_made_documents", { id });
    assert.deepEqual((await kit.give("list_made_documents", { job: job.id })).made, []);
    // Asked for again before the first writing has ended: what that one still brings is not taken for the new one's.
    again = (await kit.give("make_documents", { job: job.id })).id;
  } finally {
    writeFileSync(go, "");
  }
  const made = [await working, await kit.settled(again)];
  assert.deepEqual(made.map((m) => [m.state, m.files.length]), [["ready", 2], ["ready", 2]]);
  assert.deepEqual(readdirSync(join(kit.data, "tailored")).sort(), made.map((m) => m.folder.split("/")[1]).sort());
});

test("what the judge finds is shown with the documents, and a judge that is away costs no second write", async (t) => {
  const strict = await alone(t, { problems: ["The letter promises Kubernetes."] });
  const judged = await strict.settled((await strict.give("make_documents", { posting: POSTING })).id);
  assert.equal(judged.state, "ready");
  assert.match(judged.problems.join(), /Kubernetes/);
  assert.equal(strict.prompts("writer").length, 2, "one rewrite");

  const away = await alone(t, { judge: "echo 'no'; exit 1" });
  const unread = await away.settled((await away.give("make_documents", { posting: POSTING })).id);
  assert.equal(unread.state, "ready");
  assert.match(unread.problems.join(), /nobody read it/);
  assert.equal(away.prompts("writer").length, 1, "the writer cannot fix what nobody read");
});

test("documents that were being written when Otium stopped are said to have failed, not written again", async (t) => {
  const kit = await alone(t);
  const { id } = await kit.give("make_documents", { posting: POSTING });
  // Only a stop in the middle of a write leaves this state.
  const db = openCoreDatabase(kit.data);
  db.prepare("UPDATE made_documents SET state = 'writing'").run();
  db.close();
  kit.reopen();
  const made = await kit.settled(id);
  assert.equal(made.state, "failed");
  assert.match(made.failure, /stopped/);
  assert.equal(kit.prompts("writer").length, 0);
});

test("the judge's model being unset does not stop the documents", async (t) => {
  const kit = await alone(t);
  const settings = Settings.open(kit.data);
  settings.apply({ set: { "models.judge": "lisa" } }, "cli");
  settings.close();
  const made = await kit.settled((await kit.give("make_documents", { posting: POSTING })).id);
  assert.equal(made.state, "ready");
  assert.match(made.problems.join(), /nobody read it/);
});

test("headings written as a company speaks are told apart: what it asks for, and what it offers", () => {
  const read = readPosting({ company: "Acme GmbH", title: "Softwareentwickler", text: "Dein Spielfeld\n- Du entwickelst Dienste\n\nDamit punktest Du bei uns\n- Erfahrung mit Java\n\nDamit punkten wir bei Dir\n- 30 Tage Urlaub" });
  assert.deepEqual([read.responsibilities, read.must_haves], [["Du entwickelst Dienste"], ["Erfahrung mit Java"]]);
});

test("the keywords of a posting are matched with the closest approved base CV, by code alone", async (t) => {
  const kit = await alone(t);
  const matched = await kit.give("match_keywords", { posting: POSTING });
  assert.deepEqual(matched.base, { id: "ai-engineer", family: "AI engineer", version: 1 });
  assert.ok(matched.asked.includes("Python") && matched.found.includes("Python"), JSON.stringify(matched));
  assert.ok(!matched.asked.includes("Hamburg"), "a place is no skill");
  const lacking = await kit.give("match_keywords", { posting: { ...POSTING, text: `${TEXT}\nTools: Python, Kafka, Terraform` } });
  assert.deepEqual(["Kafka", "Terraform"].map((k) => [lacking.asked.includes(k), lacking.found.includes(k)]), [[true, false], [true, false]]);
  assert.deepEqual([kit.prompts("writer"), kit.prompts("judge")], [[], []], "no model is asked");

  // The same words the documents are then written with.
  const made = await kit.settled((await kit.give("make_documents", { posting: POSTING })).id);
  assert.deepEqual(made.keywords, { asked: matched.asked, found: matched.found });
});

test("without an approved base CV there is nothing to match, and a job that is not in the list is refused", async (t) => {
  const kit = await alone(t, { base: false });
  assert.deepEqual(await kit.give("match_keywords", { posting: POSTING }), { base: null, asked: [], found: [] });
  await assert.rejects(kit.give("match_keywords", { job: "found-99" }), /no job found-99/);
  await assert.rejects(kit.give("match_keywords", {}), /either a posting or a job/);
});
