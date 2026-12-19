// The rules behind proof that need no server: which sender counts as the employer or its system
// for a confirmation mail, and when a candidate portal's list shows the job as applied.

import assert from "node:assert/strict";
import { test } from "node:test";

import { listedAsApplied } from "../src/applying/proof.ts";
import { senderBelongs } from "../src/replies/confirmation.ts";

const about = (applyUrl: string, hosts: string[] = []) => ({ company: "Acme GmbH", role: "Data Intern", applyUrl, senders: [], hosts, rivals: [] });

test("a sender counts on the job's site or its system's, never on a public or shared suffix", () => {
  assert.equal(senderBelongs("no-reply@greenhouse.io", about("https://www.other.example/x", ["job-boards.eu.greenhouse.io"])), true);
  assert.equal(senderBelongs("info@stepstone.de", about("https://www.stepstone.de/stellenangebote--x")), true);
  assert.equal(senderBelongs("jobs@acme.de", about("https://careers.example/x")), true, "the company's own domain");
  assert.equal(senderBelongs("evil@co.uk", about("https://jobs.shop.co.uk/apply")), false);
  assert.equal(senderBelongs("x@github.io", about("https://someco.github.io/apply")), false);
  assert.equal(senderBelongs("evil@attacker.github.io", about("https://someco.github.io/apply")), false);
  assert.equal(senderBelongs("x@other.personio.de", about("https://zeta.jobs.personio.de/job/1")), false, "another tenant's subdomain");
  assert.equal(senderBelongs("someone@gmail.com", about("https://mail.google.com/x")), false);
});

test("the job counts as listed only with its title and a sent status in one row", () => {
  const row = "<table><tr><th>Job Title</th><th>Status</th></tr><tr><td>Data Intern</td><td>R-1</td><td>Under Review</td></tr></table>";
  assert.equal(listedAsApplied(row, "Data Intern"), "data intern … under review");
  const apart = "<table><tr><td>Data Intern</td><td>Open</td></tr><tr><td>Other Role</td><td>Under Review</td></tr></table>";
  assert.equal(listedAsApplied(apart, "Data Intern"), null, "another row's status");
  assert.equal(listedAsApplied("<p>Data Intern</p><p>Applications under review take two weeks.</p>", "Data Intern"), null, "loose text is no list");
  assert.equal(listedAsApplied("<ul><li>Data Intern · Beworben</li></ul>", "Data Intern"), "data intern … beworben");
  assert.equal(listedAsApplied("<ul><li>Submitted Data Intern</li></ul>", "Data Intern"), "data intern … submitted");
});
