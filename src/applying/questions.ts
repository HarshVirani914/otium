// The questions a job's form asked that nothing answered, and the answers that hold for one job only.
// Reads what applying recorded and the answer bank; giving the answers and handing the job back is
// the core's.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { compact, lookupAnswer, type AnswerEntry } from "../answers/bank.ts";
import { answersOf } from "../core/answers.ts";
import { attemptOf } from "../core/attempts.ts";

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

/** The required questions the job's form asked and nothing answers; whether the job waits for them is the caller's to know. None once Submit was clicked: that form is not filled in again. */
export function openQuestions(db: DatabaseSync, jobId: string): OpenQuestion[] {
  const attempt = attemptOf(db, jobId);
  if (attempt.submitClickedAt !== null) return [];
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
