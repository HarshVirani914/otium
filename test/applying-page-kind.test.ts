// What a page is, for recording where a job is applied to, read from its accessibility snapshot:
// a form in a modal, a frame or a single-page app counts, a LinkedIn posting with only Easy Apply
// is not mistaken for one with a company link, a real company link still wins, and words in the
// page's text or a search box make no form. It reads no page of its own.

import assert from "node:assert/strict";
import { test } from "node:test";

import { snapshotTree } from "../src/accounts/page.ts";
import { applicationPageKind, readPageKind } from "../src/applying/classify-page.ts";

const rules = { runbooksDir: new URL("../runbooks", import.meta.url).pathname, origins: {} };
const read = (url: string, tree: string, frames: string[] = []) => ({ url, tree: snapshotTree(tree), frames });
const kind = (url: string, tree: string, frames: string[] = []) => applicationPageKind(rules, undefined, read(url, tree, frames));
const POSTING = "https://www.linkedin.com/jobs/view/4499890609/";
const EASY = '  - button "Easy Apply to this job" [ref=e9]: Easy Apply';

test("a LinkedIn posting that names the company website only in its text is Easy Apply only", () => {
  const tree = `- main [ref=e1]:\n  - paragraph [ref=e2]: You can also apply on the company website later.\n${EASY}`;
  assert.equal(kind(POSTING, tree), "linkedin-easy-apply");
});

test("a LinkedIn posting with a company link is sent to the company's page", () => {
  const tree = `- main [ref=e1]:\n  - link "Apply on company website" [ref=e2] [cursor=pointer]:\n    - /url: https://x.test/apply\n${EASY}`;
  assert.throws(() => kind(POSTING, tree), /links to the company's own application page/);
});

test("a form in a dialog is a form in a modal, and counts without a file field or an apply path", () => {
  const tree = [
    "- main [ref=e1]:",
    '  - button "Jetzt bewerben" [ref=e2]',
    '- dialog "Bewerbung" [ref=e3]:',
    '  - textbox "Vorname" [ref=e4]',
    '  - textbox "Nachname" [ref=e5]',
    '  - textbox "E-Mail" [ref=e6]',
    '  - button "Weiter" [ref=e7]',
  ].join("\n");
  assert.equal(readPageKind(rules, read("https://karriere.example.com/jobs/42", tree)).kind, "form_in_modal");
  assert.equal(kind("https://karriere.example.com/jobs/42", tree), "form");
});

test("a file upload anywhere is a form, a labelled one too", () => {
  assert.equal(kind("https://job.example.com/wizard", '- generic [ref=e1]:\n  - button "Choose File" [ref=e2]'), "form");
  assert.equal(kind("https://job.example.com/wizard", '- generic [ref=e1]:\n  - button "Lebenslauf hochladen" [ref=e2]'), "form");
});

test("a form inside a frame, or a frame from an application system's host, is a form in a frame", () => {
  const inFrame = '- iframe [ref=e1]:\n  - generic [ref=f1e1]:\n    - textbox "First name" [ref=f1e2]\n    - textbox "Email" [ref=f1e3]\n    - textbox "Phone" [ref=f1e4]\n    - button "Submit application" [ref=f1e5]';
  assert.equal(readPageKind(rules, read("https://www.acme.example/jobs/1", inFrame)).kind, "form_in_iframe");
  const unread = read("https://www.acme.example/job-listing?gh_jid=1", '- iframe "Greenhouse Job Board" [ref=e1]', ["https://job-boards.eu.greenhouse.io/embed/job_app"]);
  assert.equal(readPageKind(rules, unread).kind, "form_in_iframe");
  // A consent or tracking frame is no form.
  assert.equal(readPageKind(rules, read("https://www.acme.example/careers", "- iframe [ref=e1]", ["https://consentcdn.cookiebot.com/sdk/bc.html"])).kind, "landing");
});

test("a page with a search box or a newsletter field is no application form", () => {
  const tree = '- main [ref=e1]:\n  - searchbox "Search jobs" [ref=e2]\n  - textbox "E-mail" [ref=e3]\n  - button "Weiter" [ref=e4]';
  assert.equal(kind("https://example.com/jobs", tree), null);
});

test("words that read like a form in the page's text make no form", () => {
  const tree = '- main [ref=e1]:\n  - paragraph [ref=e2]: Send us your CV, first name and e-mail and press Apply.\n  - link "Jobs" [ref=e3]';
  assert.equal(kind("https://example.com/careers", tree), null);
});

test("a form with a visible error is an error page, and still where the job is applied to", () => {
  const tree = '- main [ref=e1]:\n  - alert [ref=e2]: Please check the marked fields.\n  - textbox "First name" [ref=e3]\n  - textbox "E-mail" [ref=e4]\n  - textbox "Phone" [ref=e5]\n  - button "Send application" [ref=e6]';
  assert.equal(readPageKind(rules, read("https://jobs.example.com/careers/1", tree)).kind, "error");
  assert.equal(kind("https://jobs.example.com/careers/1", tree), "form");
});

test("a password field or a sign-in address is a login, a wall on a board and a portal's account page elsewhere", () => {
  const password = '- main [ref=e1]:\n  - textbox "Passwort" [ref=e2]\n  - button "Anmelden" [ref=e3]';
  assert.equal(readPageKind(rules, read("https://portal.example.com/start", password)).kind, "login");
  assert.equal(kind("https://portal.example.com/start", password), "form");
  assert.equal(kind("https://www.linkedin.com/login", "- main [ref=e1]"), "login-wall");
});
