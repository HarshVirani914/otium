// What a page is, for recording where a job is applied to: a form in a modal or a single-page
// app counts, a LinkedIn posting with only Easy Apply is not mistaken for one with a company
// link, and a real company link still wins. It reads no page of its own.

import assert from "node:assert/strict";
import { test } from "node:test";

import { applicationPageKind } from "../src/applying/classify-page.ts";

const rules = { runbooksDir: "/nonexistent", origins: {} };
const kind = (url: string, html: string) => applicationPageKind(rules, undefined, url, html);
const POSTING = "https://www.linkedin.com/jobs/view/4499890609/";
const EASY = '<button aria-label="Easy Apply to this job">Easy Apply</button>';

test("a LinkedIn posting that only has the words in its embedded data is Easy Apply only", () => {
  const embedded = '<code id="i18n">{"applyOnCompanyWebsite":"Apply on company website"}</code><script>var t="Unternehmenswebsite"</script>';
  assert.equal(kind(POSTING, `${embedded}${EASY}`), "linkedin-easy-apply");
});

test("a LinkedIn posting with a company link button is sent to the company's page", () => {
  assert.throws(() => kind(POSTING, `<a href="https://x.test/apply" aria-label="Apply on company website">Apply</a>${EASY}`), /links to the company's own application page/);
});

test("a form in a modal or single-page app counts without an apply path or a file field yet", () => {
  const modal = '<div role="dialog"><input name="vorname"><input name="nachname"><input name="email"><button>Bewerbung abschicken</button></div>';
  assert.equal(kind("https://karriere.example.com/jobs/42", modal), "form");
  assert.equal(kind("https://job.example.com/wizard", '<input type="file"><p>Lebenslauf</p>'), "form");
});

test("a page with a search box or a newsletter field is no application form", () => {
  assert.equal(kind("https://example.com/jobs", '<input type="search"><input name="email"><button>Weiter</button>'), null);
});
