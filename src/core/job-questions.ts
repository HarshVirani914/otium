// Answering what a job's form asked, with the hand back in one step. Which questions are open is
// applying/questions.ts's, the answer bank is answers.ts's and the moves of a job are stages.ts's.

import { saveAnswer } from "./answers.ts";
import { attemptOf, keepAttempt } from "./attempts.ts";
import type { Change } from "./change.ts";
import { Refusal } from "./refusal.ts";
import { handBackJob } from "./stages.ts";
import { openQuestions } from "../applying/questions.ts";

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
