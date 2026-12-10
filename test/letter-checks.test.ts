// The checks a written letter must pass before it goes out unattended, run on letters built
// around the example user's evidence.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

import { storyShape } from "../src/core/evidence.ts";
import { checkLetter } from "../src/tailoring/checks.ts";
import { LETTER } from "./fake-writer.ts";

const EXAMPLE = new URL("../examples/user-data/", import.meta.url);
const stories = readdirSync(new URL("evidence/", EXAMPLE)).map((name) => storyShape.parse(parse(readFileSync(new URL(`evidence/${name}`, EXAMPLE), "utf8"))));
const given = {
  profile: readFileSync(new URL("profile/personal_profile.yml", EXAMPLE), "utf8"),
  stories,
  posting: "ML Engineer. You run Kubernetes in production, 24 days of leave.",
  terms: ["kubernetes", "terraform", "java", "postgres"],
  synonyms: [["postgresql", "postgres"]],
};

/** What fails in a letter whose one paragraph is this, as "check: reason" lines. */
const failures = (paragraph: string): string[] =>
  checkLetter(`Dear Hiring Team,\n\n${paragraph}\n\nKind regards`, given).flatMap((c) => c.failures.map((f) => `${c.check}: ${f}`));

const only = (paragraph: string, check: string, reason: RegExp): void => {
  const found = failures(paragraph);
  assert.equal(found.length, 1, `${paragraph}\n${found.join("\n")}`);
  assert.ok(found[0]!.startsWith(`${check}: `), found[0]!);
  assert.match(found[0]!, reason);
};

test("a letter that stays within the facts passes every check, and each check is listed", () => {
  const checks = checkLetter(LETTER, given);
  assert.deepEqual(checks.map((c) => c.check), ["numbers", "qualifiers", "skills", "stock_phrases", "absences"]);
  assert.deepEqual(checks.flatMap((c) => c.failures), []);
});

test("a number that is in no fact, the posting or the logistics fails", () => {
  only("I cut the typing time by 99 percent.", "numbers", /99/);
  assert.deepEqual(failures("You offer 24 days of leave. I can work 20 hours a week from 1 March 2027."), []);
});

test("a number that only the absence list holds backs nothing", () => {
  const trap = { ...stories[0]!, absences: ["ran 77 nodes"] };
  const found = checkLetter("I looked after 77 machines.", { ...given, stories: [trap] });
  assert.equal(found.find((c) => c.check === "numbers")!.failures.length, 1);
});

test("a number said without its fact's qualifiers fails", () => {
  only("30 friends used my app.", "qualifiers", /about/);
  only("About 30 people used my app.", "qualifiers", /friends/);
  assert.deepEqual(failures("About 30 friends used my app."), []);
  assert.deepEqual(failures("Etwa 30 Freunde haben meine App genutzt."), []);
});

test("a tool only a qualified fact backs needs the qualifier", () => {
  const story = storyShape.parse({ ...stories[0], facts: [{ id: "a", says: "Set up the deployment.", kind: "action", tools: ["Terraform"], qualifiers: ["co-developed"] }], facets: [] });
  const run = (letter: string) => checkLetter(letter, { ...given, stories: [story] }).find((c) => c.check === "qualifiers")!.failures;
  assert.equal(run("I built our setup with Terraform.").length, 1);
  assert.deepEqual(run("I co-developed our setup with Terraform."), []);
});

test("a skill or tool without evidence fails, unless the letter names it as a gap", () => {
  only("I run Kubernetes every day.", "skills", /kubernetes/i);
  only("Your platform is interesting, and I have used Terraform for years.", "skills", /terraform/i);
  assert.deepEqual(failures("I have not used Terraform yet."), []);
  assert.deepEqual(failures("Mit Kubernetes habe ich noch keine Erfahrung."), []);
  assert.deepEqual(failures("Terraform und Java müsste ich mir bei Ihnen neu erarbeiten."), []);
  assert.deepEqual(failures("Your team runs Kubernetes."), []);
  assert.deepEqual(failures("Meine Python-Erfahrung hilft mir beim Einstieg in Terraform."), []);
  assert.deepEqual(failures("I know Postgres well."), []);
});

test("a stock phrase fails", () => {
  only("I am passionate about logistics.", "stock_phrases", /passionate/);
});

test("a claim on the absence list fails, unless the letter denies it", () => {
  only("The tool I built is fully automated.", "absences", /fully automated/);
  only("My triage agent is used daily in production.", "absences", /used in production/);
  assert.deepEqual(failures("The tool is not fully automated, because a person checks the fields."), []);
});

test("what must never be claimed of one story may be said where another story's facts say it", () => {
  const team = storyShape.parse({ ...stories[0], id: "team", facts: [{ id: "a", says: "Built the importer with two others.", kind: "action" }], facets: [], absences: ["solo project"] });
  const own = storyShape.parse({ ...stories[0], id: "own", facts: [{ id: "b", says: "Trained the models in a solo project.", kind: "action" }], facets: [], absences: [] });
  const run = (all: (typeof team)[]) => checkLetter("I trained the models in a solo project.", { ...given, stories: all }).find((c) => c.check === "absences")!.failures.length;
  assert.deepEqual([run([team]), run([team, own])], [1, 0]);
});
