// What the Applications page says of an application: its word in the list, its five steps, the
// sentence under them, the views and filters, and the headline. "Arrived" needs proof.

import assert from "node:assert/strict";
import { test } from "node:test";

import { answersReady, headlineOf, inOrder, inView, matching, noteOf, stepsOf, whenOf, wordOf, type Tracked } from "../web/src/core/track-words.ts";

const NOW = new Date(2026, 11, 25, 15, 0);
const at = (day: number, hour = 9, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString();
const no = { done: false, at: null };
const yes = (time: string | null = null) => ({ done: true, at: time });

function app(changes: Partial<Tracked> = {}): Tracked {
  return {
    id: "job-1", company: "Hafenblick Logistik", role: "AI Engineer", status: "Submitted", channel: "autopilot", contacts: "", notes: "",
    standing: "arrived", since: at(25, 14, 36), asked: false, why: null, watchedUntil: null, proofLevel: "strong", proofBy: "url", reply: null, due: [],
    steps: { found: yes(at(24)), written: yes(at(25, 14, 28)), sent: yes(at(25, 14, 36)), arrived: yes(at(25, 14, 38)), answered: no },
    ...changes,
  };
}

test("each standing has its own word, and one that is over says how", () => {
  const words = (["needs_you", "in_progress", "no_proof", "arrived", "answered", "skipped"] as const).map((standing) => wordOf(app({ standing })));
  assert.deepEqual(words, ["Needs you", "In progress", "No proof yet", "Arrived", "Answered", "Skipped"]);
  assert.equal(wordOf(app({ standing: "over", status: "Withdrawn" })), "Withdrawn");
  assert.equal(wordOf(app({ standing: "over", status: "Ghosted" })), "No answer");
});

test("times are written as one would say them", () => {
  assert.deepEqual([at(25, 14, 36), at(24, 9), at(19), new Date(2025, 5, 3).toISOString()].map((t) => whenOf(t, NOW)), ["Today 14:36", "Yesterday", "19 Dec", "3 Jun 2025"]);
});

test("the steps say when each was reached, and where the user is waited for", () => {
  assert.deepEqual(stepsOf(app(), NOW).map((s) => [s.name, s.done, s.when]), [["Found", true, "Yesterday"], ["Written", true, "Today 14:28"], ["Sent", true, "Today 14:36"], ["Arrived", true, "Today 14:38"], ["Answered", false, ""]]);
  const waits = app({ standing: "needs_you", steps: { found: yes(at(24)), written: yes(at(25)), sent: no, arrived: no, answered: no } });
  assert.equal(stepsOf(waits, NOW)[2]?.when, "Waits for you");
  assert.equal(stepsOf(app({ standing: "no_proof", steps: { ...app().steps, arrived: no } }), NOW)[3]?.done, false);
});

test("without proof nobody is told it arrived, and a skipped one that may have gone out says so", () => {
  const open = noteOf(app({ standing: "no_proof", proofLevel: null, proofBy: null, watchedUntil: at(28, 14, 36) }), NOW)!;
  assert.equal(open.title, "No proof yet");
  assert.match(open.text, /watches your mailbox until 28 Dec/);
  assert.match(noteOf(app({ standing: "no_proof", channel: "manual", proofLevel: null, proofBy: null }), NOW)!.text, /You applied yourself/);
  assert.match(noteOf(app(), NOW)!.text, /confirmation page/);
  assert.match(noteOf(app({ proofLevel: null, proofBy: null }), NOW)!.text, /by mail/);
  assert.match(noteOf(app({ standing: "skipped", steps: { ...app().steps, sent: no, arrived: no } }), NOW)!.text, /Nothing was sent/);
  assert.match(noteOf(app({ standing: "skipped", steps: { ...app().steps, arrived: no } }), NOW)!.text, /may have/);
  assert.equal(noteOf(app({ standing: "answered", status: "Rejected" }), NOW)!.title, "They said no");
  assert.equal(noteOf(app({ standing: "answered", status: "Interviewing" }), NOW)!.title, "They want to talk to you");
});

test("the views and filters keep what they say", () => {
  const all = [app(), app({ id: "job-2", standing: "no_proof", channel: "manual", notes: "Met them at a fair" }), app({ id: "job-3", standing: "needs_you", asked: true }), app({ id: "job-4", standing: "answered", status: "Rejected" }), app({ id: "job-5", standing: "skipped" })];
  const ids = (view: Parameters<typeof inView>[1]) => all.filter((a) => inView(a, view)).map((a) => a.id);
  assert.deepEqual([ids("all").length, ids("needs-you"), ids("sent"), ids("answered")], [5, ["job-3"], ["job-1", "job-2"], ["job-4"]]);
  assert.deepEqual(inOrder(all).map((a) => a.id), ["job-3", "job-1", "job-2", "job-4", "job-5"], "what waits for the user is on top");
  const left = (f: Partial<Parameters<typeof matching>[1]>) => all.filter((a) => matching(a, { text: "", by: "all", status: "all", ...f })).map((a) => a.id);
  assert.deepEqual(left({ text: "FAIR" }), ["job-2"]);
  assert.deepEqual(left({ by: "you" }), ["job-2"]);
  assert.deepEqual(left({ by: "asked" }), ["job-3"]);
  assert.deepEqual(left({ status: "Rejected" }), ["job-4"]);
  assert.deepEqual(all.map((a) => ({ ...a, due: a.id === "job-1" ? (["no_reply"] as const) : [] })).filter((a) => matching(a as unknown as Tracked, { text: "", by: "all", status: "due" })).map((a) => a.id), ["job-1"]);
});

test("the headline counts what waits, what is out and who wrote back", () => {
  assert.deepEqual(headlineOf([]), { title: "Nothing needs you", text: "Nothing is out yet." });
  const waits = app({ id: "job-3", standing: "needs_you", steps: { ...app().steps, sent: no, arrived: no } });
  assert.deepEqual(headlineOf([app(), waits, app({ standing: "answered", status: "Replied" })]), { title: "One application needs you", text: "Two are out so far. One company has written back." });
  assert.equal(headlineOf([waits, waits]).title, "Two applications need you");
});

test("an answer is sent only when every question has one", () => {
  const questions = [{ question: "A?", options: [] }, { question: "B?", options: ["Yes", "No"] }];
  assert.equal(answersReady(questions, { "A?": "x", "B?": "  " }), false);
  assert.equal(answersReady(questions, { "A?": "x", "B?": "No" }), true);
});
