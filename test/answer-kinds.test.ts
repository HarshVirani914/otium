// How a form question is classed before the agent may answer it: the consent rules read the label,
// not what the agent says about the control, and anything unsure is the user's.

import assert from "node:assert/strict";
import { test } from "node:test";

import { consentOf, kindOf } from "../src/answers/kinds.ts";

test("only a narrow data-processing consent counts as processing; anything about third parties, transfers or checks is the user's", () => {
  assert.equal(consentOf("I agree to the processing of my personal data for this application"), "processing");
  for (const label of [
    "I consent to sharing my data with third parties",
    "I agree to the transfer of my data to countries outside the EU",
    "I agree to a background check",
    "I consent to the use of my data by our partners in connection with my application",
    "Ich stimme der Weitergabe meiner Daten an Dritte zu",
  ]) assert.equal(consentOf(label), "other", label);
});

test("a consent is a consent whatever control the agent reports", () => {
  assert.equal(kindOf("Send me our newsletter and job alerts", "ticked", "text", undefined), "consent");
  assert.equal(kindOf("I accept the general terms and conditions", "yes", "select", ["yes", "no"]), "consent");
  assert.equal(kindOf("I agree to the processing of my data for this application", "ticked", undefined, undefined), "consent");
  assert.notEqual(kindOf("Why do you want to work here?", "Because the pipelines are interesting.", "text", undefined), "consent");
});
