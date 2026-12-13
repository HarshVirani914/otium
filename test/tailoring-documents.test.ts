// The second reading of a written application must see what the writer was told about the
// company, or it reports every sentence from a company page as unbacked.

import assert from "node:assert/strict";
import { test } from "node:test";

import { profileShape } from "../src/profile/profile.ts";
import { companyBrief } from "../src/tailoring/brief.ts";
import { writeDocuments } from "../src/tailoring/documents.ts";
import { tempDir } from "./temp.ts";

test("the second reading is given the company research the writer had", async (t) => {
  const prompts: string[] = [];
  const answers = [
    JSON.stringify({ headline: "Engineer", summary: "Engineer.", letter: { salutation: "Dear team,", paragraphs: ["You build Orbit."], closing: "Regards" } }),
    JSON.stringify({ fixes: [], problems: [] }),
  ];
  const appDir = tempDir(t, "otium-documents-");
  const profile = profileShape.parse({ about: { name: "Alex Muster" } });
  const brief = companyBrief([{ about: "need", text: "Acme is rolling out Orbit to its own teams.", source: "https://acme.example/orbit" }]);

  await writeDocuments(appDir, { profile, posting: "Working student", company: "Acme", brief, cvLang: "en", letter: "en", dataDir: appDir, date: "2026-12-13" }, async (prompt) => {
    prompts.push(prompt);
    return answers[prompts.length - 1]!;
  });

  assert.equal(prompts.length, 2);
  for (const prompt of prompts) assert.ok(prompt.includes("Acme is rolling out Orbit"), "the company research is in the prompt");
});
