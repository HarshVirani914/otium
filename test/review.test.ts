// The review of what the checks marked, with the model's answer given: which marks reach it, and
// what it does with a verdict it cannot apply.

import assert from "node:assert/strict";
import { test } from "node:test";

import { marksOf, reviewMarks, rewritten } from "../src/tailoring/review.ts";

const given = { profile: "name: Alex", stories: [], posting: "A job.", text: "I led the whole team. I like maps." };

test("a number, a ruled-out claim and an untraced CV line never reach the review", () => {
  const marks = marksOf(
    [{ check: "numbers", failures: ["a number"] }, { check: "absences", failures: ["an absence"] }, { check: "claims", failures: ["no source"] }],
    [{ check: "trace", failures: ["no fact"] }, { check: "qualifiers", failures: ["no qualifier"] }],
  );
  assert.deepEqual(marks.map((m) => [m.where, m.message]), [["cover letter", "no source"], ["CV", "no qualifier"]]);
});

const marks = marksOf([{ check: "claims", failures: ["first", "second", "third"] }], []);

test("a rewrite is applied, and a mark that is left out or cannot be applied is held", async () => {
  const answer = JSON.stringify({ marks: [{ n: 1, verdict: "rewrite", old: "I led the whole team.", new: "I worked in the team." }, { n: 2, verdict: "rewrite", old: "Not in the text.", new: "x" }] });
  const judged = await reviewMarks(given, marks, async () => `\`\`\`json\n${answer}\n\`\`\``);
  assert.deepEqual(judged.map((j) => j.verdict), ["rewrite", "hold", "hold"]);
  assert.equal(rewritten(given.text, judged), "I worked in the team. I like maps.");
});

test("an answer that is not in the asked form fails the review", async () => {
  await assert.rejects(reviewMarks(given, marks, async () => "looks good to me"), /not in the asked form/);
});
