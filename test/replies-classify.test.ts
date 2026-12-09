// Reading an employer's mail: which wordings count as a confirmation of an application. The
// result decides whether a mail can prove a submission, so each wording a real portal used
// is pinned here, with the mails that merely look like one.

import assert from "node:assert/strict";
import { test } from "node:test";

import { classifyReply } from "../src/replies/classify.ts";

test("a thank-you for the application in the wordings portals use is a confirmation", () => {
  const confirmations: [string, string][] = [
    ["Ihre Bewerbung bei Acme", "Hallo Max, vielen Dank für die Bewerbung auf die Stelle Praktikant (m/w/d), Referenz AC0004B7D, BewerberID: 8706635. Wir melden uns."],
    ["Bewerbung", "Vielen Dank für Ihre Online-Bewerbung! Ihre Unterlagen sind bei uns angekommen."],
    ["Acme Karriere", "Danke für die Bewerbung bei uns. Wir prüfen Ihre Unterlagen."],
    ["Application", "Thank you for your online application. Reference 4711."],
  ];
  for (const [subject, text] of confirmations) assert.equal(classifyReply(subject, text).class, "confirmation", text);
});

test("mails that only look like a thank-you are not confirmations", () => {
  const others: [string, string][] = [
    ["Neuigkeiten", "Vielen Dank für die Einladung zu Ihrem Event. Wir sehen uns."],
    ["Talent Community", "Danke für Ihr Vertrauen in unseren Newsletter."],
    ["Your application", "Unfortunately, we will not be moving forward with your application."],
  ];
  for (const [subject, text] of others) assert.notEqual(classifyReply(subject, text).class, "confirmation", text);
});
