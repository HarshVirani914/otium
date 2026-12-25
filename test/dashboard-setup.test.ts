// The guided setup's words: where the user is, what the sky shows for it, what a step puts into the
// profile and what is said at the end. The steps and what they lack are the service's (setup.test.ts).

import assert from "node:assert/strict";
import { test } from "node:test";

import { SETUP_STEPS } from "../src/core/setup-steps.ts";
import { DEFINITIONS } from "../src/settings/definitions.ts";
import * as words from "../web/src/core/setup-words.ts";
import { setupFromHash } from "../web/src/routes.ts";

const ALL: words.SetupStep[] = [...SETUP_STEPS];
const search = { id: "", name: "", queries: [] as string[], keywords: [] as string[] };

test("every step the service names has its words here", () => {
  for (const step of SETUP_STEPS) assert.ok(words.TITLES[step].length > 0, step);
});

test("the way through follows the steps the chosen parts need", () => {
  assert.equal(words.after("choose", ["look"]), "look");
  assert.equal(words.after("look", ["look"]), "ready");
  assert.equal(words.before("look", ["look"]), "choose");
  assert.equal(words.before("ready", ["look", "writer"]), "writer");
  assert.equal(words.whereLine("choose", ALL), "");
  assert.equal(words.whereLine("cv", ["writer", "cv", "base"]), "Step 2 of 3");
  assert.equal(words.whereLine("ready", ALL), "Done");
});

test("a dot is full only for a step that was done", () => {
  assert.deepEqual(words.dotsOf("cv", ["look", "writer", "cv", "base"], ["writer"]), ["done", "open", "now", "open"]);
  assert.deepEqual(words.dotsOf("ready", ["look"], []), ["done"]);
});

test("the sun rises with every step and is up only at the end", () => {
  const way = ["choose", ...ALL, "ready"] as words.Place[];
  const heights = way.map((at) => words.sunAt(at, ALL, 3));
  assert.deepEqual(heights, [...heights].sort((a, b) => a - b));
  assert.equal(heights.at(-1), 1);
  assert.ok(heights.at(-2)! < 1);
  assert.equal(words.sunAt("ready", ["look"], 1), 1);
});

test("a title is both asked for and matched on, and a word the user added stays", () => {
  const first = words.withTitles(search, ["Nurse", "Midwife"]);
  assert.deepEqual([first.name, first.queries, first.keywords], ["Nurse", ["Nurse", "Midwife"], ["Nurse", "Midwife"]]);
  const edited = words.withTitles({ ...first, name: "Clinics", keywords: ["Nurse", "Midwife", "Carer"] }, ["Midwife", "Paramedic"]);
  assert.deepEqual([edited.name, edited.queries, edited.keywords], ["Clinics", ["Midwife", "Paramedic"], ["Midwife", "Carer", "Paramedic"]]);
  assert.equal(words.withTitles(first, ["Midwife"]).name, "Midwife", "a name that was only the first title follows it");
});

const job = (title: string, company: string) => ({ title, company, what: `Work at ${company}` });
const read = {
  about: { name: "Robin Example", city: "Hamburg", email: "robin@example.com", phone: "", linkedin: "", github: "" },
  experience: [{ entry: job("Developer", "Northwind"), doubts: [] }, { entry: job("Intern", "Contoso"), doubts: ["The number 40 is not in your CV."] }],
  projects: [{ entry: { title: "Tide clock" }, doubts: [] }],
  education: [],
  skills: ["Python", "SQL"],
  languages: [{ name: "German", level: "C1" }],
  certifications: [],
  left_out: [],
};

test("what does not stand in the CV starts unticked", () => {
  assert.deepEqual([...words.tickedAtFirst(read)], ["experience 0", "projects 0", "skill Python", "skill SQL", "language 0"]);
});

test("only what is ticked reaches the profile, and nothing there is replaced or doubled", () => {
  const profile = { about: { name: "R. Example", city: "", email: "", phone: "", linkedin: "", github: "", website: "w" }, experience: [job("developer ", "Northwind")], projects: [], education: [], skills: ["python"], languages: [], certifications: [] };
  const ticked = new Set(["experience 0", "projects 0", "skill SQL", "skill Python"]);
  const merged = words.withRead(profile, read, ticked);
  assert.deepEqual(merged.about, { ...profile.about, city: "Hamburg", email: "robin@example.com" });
  assert.deepEqual(merged.experience, profile.experience);
  assert.deepEqual(merged.projects, [{ title: "Tide clock" }]);
  assert.deepEqual(merged.skills, ["python", "SQL"]);
  assert.deepEqual(merged.languages, []);
});

test("the mail server is known from common addresses and asked for otherwise", () => {
  assert.equal(words.mailServer("robin@Gmail.com"), "imap.gmail.com");
  assert.equal(words.mailServer("robin@gmx.de"), "imap.gmx.net");
  assert.equal(words.mailServer("robin@example.com"), "");
  assert.match(words.mailHint("robin@gmail.com"), /app password/);
  assert.match(words.mailHint("robin@outlook.com"), /does not let/);
});

test("nobody is left with a checker on an endpoint they never set", () => {
  const shipped = new Map(DEFINITIONS.map((d) => [d.key, d.default] as const));
  const first = words.modelsAtFirst(shipped);
  assert.deepEqual([first["models.writer"], first["models.judge"], first["models.mail"]], ["claude", "claude", "claude"]);
  assert.notEqual(first["models.writer_model"], first["models.judge_model"]);
  // With an endpoint the choice was the user's own.
  assert.equal(words.modelsAtFirst(new Map([...shipped, ["model.api", "http://localhost:1/v1"]]))["models.judge"], "lisa");
  assert.equal(words.modelsAtFirst(new Map<string, unknown>([["models.writer", "claude"], ["models.judge", "claude"]]))["models.judge_model"], "haiku");
});

test("pay is asked for the kinds of job looked for", () => {
  assert.deepEqual(words.payKinds([]), ["full_time"]);
  assert.deepEqual(words.payKinds([{ enabled: true, jobTypes: ["internship", "full-time"] }, { enabled: false, jobTypes: ["working-student"] }]), ["full_time", "internship"]);
});

test("switching Autopilot on lets one search apply, unless one already does", () => {
  const show = { enabled: true, mode: "show" };
  assert.deepEqual(words.withApplying([{ ...show, enabled: false }, { ...show, filters: {} }, show, show]).map((s) => s.mode), ["show", "show", "show-and-apply", "show"]);
  const applying = [show, { ...show, mode: "show-and-apply" }];
  assert.deepEqual(words.withApplying(applying), applying);
});

test("Autopilot is not offered as ready while the profile cannot be compared", () => {
  const profile = { skills: ["Cooking"], availability: { noticeDays: 0 as number | null }, searches: [{ enabled: true }] };
  assert.equal(words.autopilotLacks(profile), null);
  assert.match(words.autopilotLacks({ ...profile, skills: [] })!.text, /skills/);
  assert.match(words.autopilotLacks({ ...profile, availability: { noticeDays: null } })!.text, /start/);
  assert.match(words.autopilotLacks({ ...profile, searches: [] })!.text, /search/);
});

test("the end never says all is done while something is lacking", () => {
  const lacks = [{ what: "No base CV is approved.", fix: "", step: "base" as const }];
  const steps = (l: words.Lack[]) => [{ step: "look" as const, lacks: [] }, { step: "base" as const, lacks: l }];
  assert.equal(words.readyWords({ steps: steps([]), later: [], other: [] }).title, "The sun is up.");
  const open = words.readyWords({ steps: steps(lacks), later: ["base"], other: [] });
  assert.equal(open.title, "Almost there.");
  assert.match(open.text, /^1 step is left/);
  // Left for later and since done elsewhere.
  assert.equal(words.readyWords({ steps: steps([]), later: ["base"], other: [] }).title, "The sun is up.");
  assert.equal(words.readyWords({ steps: steps([]), later: [], other: lacks }).title, "Almost there.");
  // Mail is never lacking by the service's word, but leaving it out was the user's.
  assert.deepEqual(words.openSteps({ steps: [{ step: "mail", lacks: [] }], later: ["mail"], other: [] }), ["mail"]);
});

test("the setup has an address of its own for each step", () => {
  assert.equal(setupFromHash("#setup"), "");
  assert.equal(setupFromHash("#setup/look"), "look");
  for (const hash of ["", "#jobs", "#settings", "#setups"]) assert.equal(setupFromHash(hash), null);
});
