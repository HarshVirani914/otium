// Base CVs through the real service: drafting from the profile with a stand-in writer, what the
// code copies and what it refuses to take from the model, and the edit, approve and retire rules.

import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { startCore, type Surface } from "./core-kit.ts";

const ROOT = new URL("../", import.meta.url).pathname;

/** What the writer answers: one good bullet, ones with no source or a false one, a skill the profile lacks, and an employer it made up. */
const ANSWER = {
  headline: "AI engineer",
  summary: "Builds LLM tools that dispatchers use.",
  experience: [
    {
      ref: "experience:northwind_dev",
      company: "Acme Corp",
      title: "Principal Engineer",
      start: "2010-01",
      bullets: [
        { text: "Built a tool that reads delivery notes and fills the shipment form.", from: "experience:northwind_dev" },
        { text: "Led a team of 40 engineers." },
        { text: "Won an industry award.", from: "experience:ghost" },
      ],
    },
    { ref: "experience:nowhere", bullets: [{ text: "Ran a company.", from: "experience:nowhere" }] },
  ],
  projects: [{ ref: "projects:#0", bullets: [{ text: "Built a bike price tracker.", from: "projects:#0" }] }],
  skills: ["Python", "FastAPI", "Rust"],
};

async function core(t: TestContext, options: { facts?: boolean; answer?: unknown } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "otium-basecv-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "writer.sh");
  const sent = join(dir, "prompt.txt");
  writeFileSync(command, `#!/bin/bash\ncat > "${sent}"\ncat <<'ANSWER'\n${JSON.stringify(options.answer ?? ANSWER)}\nANSWER\n`);
  chmodSync(command, 0o755);
  const kit = await startCore(t, { env: { AUTOPILOT_CLAUDE_COMMAND: command }, facts: options.facts });
  return { ...kit, prompt: () => readFileSync(sent, "utf8") };
}

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

const draft = (surface: Surface, families = [{ name: "AI engineer", titles: ["AI Engineer", "ML Engineer"] }]) => done(surface, "draft_base_cvs", { families });

test("drafting copies employers, titles and dates from the profile and drops what has no source", async (t) => {
  const { http } = await core(t);
  const out = await draft(http);
  assert.equal(out["drafts"].length, 1);
  const cv = (await done(http, "get_base_cv", { id: out["drafts"][0].id }))["base"];
  assert.deepEqual([cv.status, cv.version, cv.family, cv.titles], ["draft", 1, "AI engineer", ["AI Engineer", "ML Engineer"]]);

  const job = cv.content.experience[0];
  assert.deepEqual([job.employer, job.title, job.start, job.end], ["Northwind Logistics GmbH", "Working Student Software Development", "2025-11", ""], "the model's Acme Corp and its dates are never used");
  assert.deepEqual(job.bullets.map((b: any) => [b.text, b.from]), [["Built a tool that reads delivery notes and fills the shipment form.", "experience:northwind_dev"]]);
  assert.equal(cv.content.experience.length, 1, "an entry the profile does not have is not taken");
  assert.deepEqual(cv.content.projects.map((p: any) => [p.title, p.bullets.length]), [["Side project", 1]]);
  assert.deepEqual(cv.content.skills, ["Python", "FastAPI"], "a skill the profile lacks is dropped");
  assert.equal(out["drafts"][0].dropped, 4, "three bullets (no source, a false one, an entry the profile lacks) and one skill were dropped, and the report says so");
  assert.ok(cv.content.education.length === 2 && cv.content.languages.length === 2, "education and languages are copied by code, not written");
});

test("the writer is shown the profile without the form details, and a profile is needed", async (t) => {
  const kit = await core(t);
  await draft(kit.http);
  assert.match(kit.prompt(), /Northwind Logistics GmbH/);
  assert.doesNotMatch(kit.prompt(), /Musterstraße|alex@example\.com/, "the address and email are for forms only");

  const bare = await core(t, { facts: false });
  const refused = await bare.http.give("draft_base_cvs", { families: [{ name: "AI engineer", titles: [] }] });
  assert.match(refused.refused ?? "", /profile/i);
});

test("each bullet has a stable id that stays when a version is edited", async (t) => {
  const { http } = await core(t);
  const id = (await draft(http))["drafts"][0].id;
  const first = (await done(http, "get_base_cv", { id }))["base"];
  const bullet = first.content.experience[0].bullets[0];
  assert.match(bullet.id, /^b\d+$/);
  await done(http, "approve_base_cv", { id, version: 1 });
  await done(http, "edit_base_cv", { id, based_on: 1, set_bullets: [{ id: bullet.id, text: "Built a delivery-note reader." }] });
  const second = (await done(http, "get_base_cv", { id }))["base"];
  assert.equal(second.version, 2);
  assert.deepEqual(second.content.experience[0].bullets.map((b: any) => [b.id, b.text]), [[bullet.id, "Built a delivery-note reader."]]);
});

test("an edit adds a bullet only with a real source and never changes what the profile owns", async (t) => {
  const { http } = await core(t);
  const id = (await draft(http))["drafts"][0].id;
  await done(http, "edit_base_cv", { id, based_on: 1, add_bullets: [{ entry: "experience:northwind_dev", text: "Wrote the test set." }] });
  const cv = (await done(http, "get_base_cv", { id }))["base"];
  assert.equal(cv.version, 1, "a draft is edited in place");
  assert.equal(cv.content.experience[0].bullets.length, 2);

  const ghost = await http.give("edit_base_cv", { id, based_on: 1, add_bullets: [{ entry: "experience:ghost", text: "Ran a company." }] });
  assert.match(ghost.refused ?? "", /experience:ghost/);
  const stale = await http.give("edit_base_cv", { id, based_on: 7, headline: "Other" });
  assert.match(stale.refused ?? "", /version/i);
  const owned = await http.give("edit_base_cv", { id, based_on: 1, set_bullets: [{ id: "b99", text: "x" }] });
  assert.match(owned.refused ?? "", /b99/);
});

test("an approved version stays in use while a new draft is edited, until the draft is approved", async (t) => {
  const { http } = await core(t);
  const id = (await draft(http))["drafts"][0].id;
  assert.equal((await done(http, "list_base_cvs"))["bases"][0].approved_version, null, "nothing is usable before approval");
  await done(http, "approve_base_cv", { id, version: 1 });
  await done(http, "edit_base_cv", { id, based_on: 1, headline: "Applied AI engineer" });

  const row = (await done(http, "list_base_cvs"))["bases"][0];
  assert.deepEqual([row.latest_version, row.latest_status, row.approved_version], [2, "draft", 1]);
  assert.equal((await done(http, "get_base_cv", { id, approved: true }))["base"].content.headline, "AI engineer");

  await done(http, "approve_base_cv", { id, version: 2 });
  const after = (await done(http, "list_base_cvs"))["bases"][0];
  assert.deepEqual([after.approved_version, after.latest_status], [2, "approved"]);
  assert.equal((await done(http, "get_base_cv", { id, version: 1 }))["base"].status, "retired", "the older approval is retired");
});

test("only the user approves, edits or retires; the agent may list, read and draft", async (t) => {
  const { http, mcp } = await core(t);
  const id = (await draft(mcp))["drafts"][0].id;
  assert.equal((await done(mcp, "list_base_cvs"))["bases"].length, 1);
  for (const [command, input] of [
    ["approve_base_cv", { id, version: 1 }],
    ["edit_base_cv", { id, based_on: 1, headline: "x" }],
    ["retire_base_cv", { id }],
  ] as const) {
    const refused = await mcp.give(command, input);
    assert.match(refused.refused ?? "", /not yours to give/, command);
  }
  const blank = await http.give("approve_base_cv", { id: "nothing", version: 1 });
  assert.match(blank.refused ?? "", /no base CV/i);
});

test("a draft without a headline cannot be approved, and retiring leaves nothing in use", async (t) => {
  const { http } = await core(t, { answer: { ...ANSWER, headline: "" } });
  const id = (await draft(http))["drafts"][0].id;
  const refused = await http.give("approve_base_cv", { id, version: 1 });
  assert.match(refused.refused ?? "", /headline/i);
  await done(http, "edit_base_cv", { id, based_on: 1, headline: "AI engineer" });
  await done(http, "approve_base_cv", { id, version: 1 });
  await done(http, "retire_base_cv", { id });
  const row = (await done(http, "list_base_cvs"))["bases"][0];
  assert.deepEqual([row.approved_version, row.latest_status], [null, "retired"]);
});

test("drafting a family again makes the next draft version and keeps the approved one in use", async (t) => {
  const { http } = await core(t);
  const id = (await draft(http))["drafts"][0].id;
  await done(http, "approve_base_cv", { id, version: 1 });
  const again = (await draft(http))["drafts"][0];
  assert.deepEqual([again.id, again.version], [id, 2]);
  assert.equal((await done(http, "list_base_cvs"))["bases"][0].approved_version, 1);
});

test("the list says when each was drafted and when the one in use was approved", async (t) => {
  const { http } = await core(t);
  const id = (await draft(http))["drafts"][0].id;
  const drafted = (await done(http, "list_base_cvs"))["bases"][0];
  assert.match(drafted.at, /^\d{4}-/);
  assert.equal(drafted.approved_at, null);
  await done(http, "approve_base_cv", { id, version: 1 });
  await done(http, "edit_base_cv", { id, based_on: 1, headline: "AI engineer, tools" });
  const edited = (await done(http, "list_base_cvs"))["bases"][0];
  assert.deepEqual([edited.latest_status, edited.approved_version], ["draft", 1]);
  assert.match(edited.approved_at, /^\d{4}-/, "the approved one stays in use while the draft is read");
});

test("a yes counts only for the draft as it was read", async (t) => {
  const { http } = await core(t);
  const id = (await draft(http))["drafts"][0].id;
  const read = (await done(http, "get_base_cv", { id }))["base"];
  await new Promise((r) => setTimeout(r, 5));
  await done(http, "edit_base_cv", { id, based_on: 1, headline: "Something else" });
  const refused = await http.give("approve_base_cv", { id, version: 1, read_at: read.at });
  assert.match(refused.refused ?? "", /changed since you read it/);
  assert.equal((await done(http, "list_base_cvs"))["bases"][0].approved_version, null);
  const again = (await done(http, "get_base_cv", { id }))["base"];
  await done(http, "approve_base_cv", { id, version: 1, read_at: again.at });
  assert.equal((await done(http, "list_base_cvs"))["bases"][0].approved_version, 1);
});

test("CONTEXT.md defines Base CV and Role family", () => {
  const text = readFileSync(join(ROOT, "CONTEXT.md"), "utf8");
  assert.match(text, /^\*\*Base CV\*\*:/m);
  assert.match(text, /^\*\*Role family\*\*:/m);
});

const GROUPED = { ...ANSWER, skills: [{ group: "Languages", skills: ["Python", "Rust"] }, { group: "Backend", skills: ["FastAPI", "Python"] }, { group: "Cloud", skills: ["Rust"] }] };

test("skills are drafted in named groups, each skill once and only when the profile has it", async (t) => {
  const kit = await core(t, { answer: GROUPED });
  const id = (await draft(kit.http))["drafts"][0].id;
  const { content } = (await done(kit.http, "get_base_cv", { id }))["base"];
  assert.deepEqual(content.skill_groups, [{ name: "Languages", skills: ["Python"] }, { name: "Backend", skills: ["FastAPI"] }], "a group left empty is not kept");
  assert.deepEqual(content.skills, ["Python", "FastAPI"], "the plain list holds the same skills");
  assert.match(kit.prompt(), /groups?/i);
  assert.match(kit.prompt(), /leave out/i, "the writer is told not to list everything");
});

test("the user regroups skills in one edit, and a skill taken off the plain list leaves its group", async (t) => {
  const { http } = await core(t, { answer: GROUPED });
  const id = (await draft(http))["drafts"][0].id;
  const groups = [{ name: "Tools", skills: ["FastAPI", "Python", "FastAPI"] }, { name: "Empty", skills: [] }];
  const edited = (await done(http, "edit_base_cv", { id, based_on: 1, skill_groups: groups }))["base"].content;
  assert.deepEqual([edited.skill_groups, edited.skills], [[{ name: "Tools", skills: ["FastAPI", "Python"] }], ["FastAPI", "Python"]]);

  const fewer = (await done(http, "edit_base_cv", { id, based_on: 1, skills: ["Python"] }))["base"].content;
  assert.deepEqual([fewer.skill_groups, fewer.skills], [[{ name: "Tools", skills: ["Python"] }], ["Python"]]);

  const both = await http.give("edit_base_cv", { id, based_on: 1, skills: ["Python"], skill_groups: groups });
  assert.match(both.refused ?? "", /skill_groups/);
});

/** A stand-in writer that drafts, and then answers each line it is asked to translate by `rule`. */
async function translating(t: TestContext, rule: string) {
  const dir = mkdtempSync(join(tmpdir(), "otium-german-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "writer.mjs");
  writeFileSync(
    command,
    `#!${process.execPath}
import { appendFileSync, readFileSync } from "node:fs";
const prompt = readFileSync(0, "utf8");
if (!prompt.startsWith("You translate")) { console.log(${JSON.stringify(JSON.stringify({ ...ANSWER, experience: [{ ref: "experience:northwind_dev", bullets: [{ text: "Cut entry time by 40 percent with Python.", from: "experience:northwind_dev" }] }] }))}); process.exit(0); }
appendFileSync(${JSON.stringify(join(dir, "asked"))}, "x");
const asked = readFileSync(${JSON.stringify(join(dir, "asked"))}, "utf8").length;
const lines = JSON.parse(prompt.slice(prompt.lastIndexOf("\\n[") + 1));
const rule = ${rule};
console.log(JSON.stringify({ lines: lines.map((l) => ({ n: l.n, german: rule(l.text, asked) })) }));
`,
  );
  chmodSync(command, 0o755);
  const kit = await startCore(t, { env: { AUTOPILOT_CLAUDE_COMMAND: command } });
  const id = (await draft(kit.http))["drafts"][0].id as string;
  return { ...kit, id, asked: () => readFileSync(join(dir, "asked"), "utf8").length };
}

test("a German version is a draft of its own that the user approves; the approved one stays in use until then", async (t) => {
  const { http, id, asked } = await translating(t, `(text) => "DE " + text`);
  await done(http, "approve_base_cv", { id, version: 1 });
  const out = await done(http, "translate_base_cv", { id, based_on: 1 });
  assert.deepEqual([out["base"].version, out["base"].status, out["base"].german_missing], [2, "draft", []]);
  const line = out["base"].content.german.find((g: any) => g.text.startsWith("Cut entry"));
  assert.equal(line.german, "DE Cut entry time by 40 percent with Python.");
  assert.equal(asked(), 1, "one call when every line came back sound");
  const used = (await done(http, "get_base_cv", { id, approved: true }))["base"];
  assert.deepEqual([used.version, used.content.german], [1, []]);
  assert.ok(used.german_missing.length > 0);
});

test("a German line that changes a number or loses a skill is asked for once more, then left out and named", async (t) => {
  const wrong = await translating(t, `(text) => text.startsWith("Cut") ? "Senkte den Aufwand um 60 Prozent." : text`);
  const out = await done(wrong.http, "translate_base_cv", { id: wrong.id, based_on: 1 });
  assert.equal(wrong.asked(), 2);
  assert.deepEqual(out["base"].german_missing, ["Cut entry time by 40 percent with Python."]);
  const fixed = await translating(t, `(text, asked) => text.startsWith("Cut") ? (asked > 1 ? "Senkte den Aufwand mit Python um 40 Prozent." : "Senkte den Aufwand um 40 Prozent.") : text`);
  assert.deepEqual((await done(fixed.http, "translate_base_cv", { id: fixed.id, based_on: 1 }))["base"].german_missing, []);
});

test("rewording an English line makes its German one missing, and the user can word the German", async (t) => {
  const { http, id, asked } = await translating(t, `(text) => "DE " + text`);
  await done(http, "translate_base_cv", { id, based_on: 1 });
  const bullet = (await done(http, "get_base_cv", { id }))["base"].content.experience[0].bullets[0];
  const edited = (await done(http, "edit_base_cv", { id, based_on: 1, set_bullets: [{ id: bullet.id, text: "Cut entry time in half." }] }))["base"];
  assert.deepEqual(edited.german_missing, ["Cut entry time in half."]);
  const worded = (await done(http, "edit_base_cv", { id, based_on: 1, set_german: [{ text: "Cut entry time in half.", german: "Halbierte die Eingabezeit." }] }))["base"];
  assert.deepEqual(worded.german_missing, []);
  const refused = await http.give("edit_base_cv", { id, based_on: 1, set_german: [{ text: "Never said.", german: "Nie gesagt." }] });
  assert.match(refused.refused ?? "", /Never said/);
  assert.equal(asked(), 1);
  const again = await http.give("translate_base_cv", { id, based_on: 1 });
  assert.match(again.refused ?? "", /already/i, "nothing is asked when nothing is missing");
});

test("a project whose last line is taken out leaves the base CV; a job stays, as a gap would raise a question", async (t) => {
  const { http } = await core(t);
  const id = (await draft(http))["drafts"][0].id;
  const { content } = (await done(http, "get_base_cv", { id }))["base"];
  const lines = [...content.projects, ...content.experience].flatMap((e: any) => e.bullets.map((b: any) => b.id));
  const left = (await done(http, "edit_base_cv", { id, based_on: 1, remove_bullets: lines }))["base"].content;
  assert.deepEqual([left.projects.length, left.experience.length], [0, 1]);
});
