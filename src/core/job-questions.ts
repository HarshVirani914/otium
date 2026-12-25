// The questions a form asked that nothing answered, for the job that waits because of them, and
// answering them with the hand back in one step. Owns which are still open and the answers that hold
// for one job only; the answer bank is answers.ts's, the moves of a job are stages.ts's.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { compact, lookupAnswer, type AnswerEntry } from "../answers/bank.ts";
import { answersOf, saveAnswer } from "./answers.ts";
import { attemptOf, keepAttempt } from "./attempts.ts";
import type { Change } from "./change.ts";
import { Refusal } from "./refusal.ts";
import { handBackJob, stateOf } from "./stages.ts";

export const openQuestionShape = z.strictObject({
  question: z.string(),
  /** What the page lets the user choose from; empty for one answered in their own words, or when the agent did not say. */
  options: z.array(z.string()),
});
export type OpenQuestion = z.infer<typeof openQuestionShape>;

/** What may answer a form of this job: the bank, and what the user answered for this job only. The bank goes first, as the later word. */
export function answersFor(db: DatabaseSync, jobId: string): AnswerEntry[] {
  const bank = answersOf(db);
  const once = attemptOf(db, jobId).givenOnce.map(({ question, answer }, i) => ({ id: `${jobId}-answer-${i + 1}`, questions: [question], answer }));
  return [...bank, ...once.filter((e) => lookupAnswer(bank, e.questions[0] as string, true).status !== "answered")];
}

/** The required questions the job waits with and nothing answers. None once Submit was clicked: that form is not filled in again. */
export function openQuestions(db: DatabaseSync, jobId: string): OpenQuestion[] {
  const attempt = attemptOf(db, jobId);
  if (attempt.submitClickedAt !== null || stateOf(db, jobId) !== "needs_you") return [];
  const known = answersFor(db, jobId);
  const seen = new Set(attempt.answers.map((a) => compact(a.field)));
  return attempt.unanswered
    .filter((question) => {
      const key = compact(question);
      if (seen.has(key) || lookupAnswer(known, question, true).status === "answered") return false;
      seen.add(key);
      return true;
    })
    .map((question) => ({ question, options: attempt.options[question] ?? [] }));
}

export interface GivenAnswer {
  question: string;
  answer: string;
  /** Into the answer bank, for every form that asks it; else for this job only. */
  keep: boolean;
}

/** What the agent is told when the user leaves no note of their own. */
const NOTE = "The user answered the form's questions. Look them up again with resolve_questions, then carry on.";

/**
 * Keeps the user's answers and hands the job back, or does neither. Refused for an empty answer, one
 * the page does not offer, a question the job does not wait with, and while one is left unanswered.
 */
export function answerAndHandBack(c: Change, jobId: string, given: GivenAnswer[], note: string | undefined): void {
  const open = openQuestions(c.db, jobId);
  const once: { question: string; answer: string }[] = [];
  for (const { question, answer, keep } of given) {
    const asked = open.find((q) => q.question === question);
    if (!asked) throw new Refusal(`Job ${jobId} does not ask “${question}”.`);
    if (answer.trim() === "") throw new Refusal(`The answer is empty: “${question}”.`);
    if (asked.options.length > 0 && !asked.options.includes(answer.trim())) throw new Refusal(`“${answer.trim()}” is not one of the form's options: ${asked.options.join(", ")}.`);
    if (keep) saveAnswer(c, { question, answer });
    else once.push({ question, answer: answer.trim() });
  }
  if (once.length > 0) {
    const attempt = attemptOf(c.db, jobId);
    keepAttempt(c.db, jobId, { ...attempt, givenOnce: [...attempt.givenOnce, ...once] });
  }
  const left = openQuestions(c.db, jobId);
  if (left.length > 0) throw new Refusal(`The form asks more: ${left.map((q) => `“${q.question}”`).join(", ")}. Answer every question, or the job stops there again.`);
  handBackJob({ ...c, reason: note ?? NOTE }, jobId);
}
