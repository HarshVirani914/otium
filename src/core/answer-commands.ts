// The user's answer bank in the core: its entries, the questions waiting for an answer, and the
// commands that save, edit, remove, seed and back up entries. Only the user changes it.

import { z } from "zod";

import { answersOf, editAnswer, exportAnswers, readForSeed, removeAnswer, saveAnswer, seedAnswers } from "./answers.ts";
import { changing, reading, working, type Command } from "./command.ts";
import { answerAndHandBack, openQuestions } from "./job-questions.ts";
import { Refusal } from "./refusal.ts";
import { jobRecord, recordShape } from "./stages.ts";

const entry = z.strictObject({ id: z.string(), questions: z.array(z.string()), answer: z.string() });
const pending = z.strictObject({ question: z.string(), jobs: z.array(z.string()) });
const bank = z.strictObject({ answers: z.array(entry) });

export const ANSWER_COMMANDS: readonly Command[] = [
  reading({
    name: "list_answers",
    title: "Screening answers",
    description: "The user's answer bank, and the required questions it lacks on the jobs that wait for the user.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ answers: z.array(entry), pending: z.array(pending) }),
    handle: (db) => {
      const entries = answersOf(db);
      const asked = new Map<string, string[]>();
      for (const { number } of db.prepare("SELECT number FROM core_jobs WHERE state = 'needs_you' ORDER BY number").all() as { number: number }[]) {
        for (const { question } of openQuestions(db, `job-${number}`)) asked.set(question, [...(asked.get(question) ?? []), `job-${number}`]);
      }
      return { answers: entries, pending: [...asked].map(([question, jobs]) => ({ question, jobs })) };
    },
  }),
  changing({
    name: "save_answer",
    destructive: false,
    idempotent: true,
    title: "Save an answer",
    description: "Save your answer to a screening question into the answer bank: as a new entry, or with id as another wording of that entry. Hand the waiting job back afterwards.",
    givenBy: "user",
    input: z.strictObject({ question: z.string().trim().min(1).max(500), answer: z.string().trim().max(5000), id: z.string().trim().max(80).optional() }),
    output: z.strictObject({ id: z.string(), created: z.boolean() }),
    handle: (change, input) => saveAnswer(change, input),
  }),
  changing({
    name: "answer_and_hand_back",
    destructive: false,
    idempotent: false,
    title: "Answer a form's questions",
    description:
      "Answer every question the form of a waiting job asked and hand the job back, in one step. An answer with keep goes into the answer bank for every form that asks it; else it holds for this job only. Refused for an empty answer, and while a question is left.",
    givenBy: "user",
    input: z.strictObject({
      job_id: z.string().describe("The job, for example job-3."),
      answers: z.array(z.strictObject({ question: z.string().min(1).describe("As track_applications gives it."), answer: z.string().max(5000), keep: z.boolean().describe("Use this answer whenever a form asks it.") })).min(1),
      reason: z.string().trim().min(1).max(500).optional().describe("A note for the agent, kept in the event log."),
    }),
    output: recordShape,
    handle: (change, input) => {
      answerAndHandBack(change, input.job_id, input.answers, input.reason);
      return jobRecord(change.db, input.job_id);
    },
  }),
  changing({
    name: "edit_answer",
    destructive: false,
    idempotent: true,
    title: "Edit an answer",
    description: "Change the answer of an entry, the wordings of the question it covers, or both.",
    givenBy: "user",
    input: z.strictObject({ id: z.string().trim().min(1).max(80), answer: z.string().max(5000).optional(), questions: z.array(z.string().max(500)).max(50).optional() }),
    output: bank,
    handle: (change, input) => {
      editAnswer(change, input);
      return { answers: answersOf(change.db) };
    },
  }),
  changing({
    name: "remove_answer",
    destructive: true,
    idempotent: true,
    title: "Remove an answer",
    description: "Remove an entry; the questions it covered are unknown again.",
    givenBy: "user",
    input: z.strictObject({ id: z.string().trim().min(1).max(80) }),
    output: bank,
    handle: (change, input) => {
      removeAnswer(change, input.id);
      return { answers: answersOf(change.db) };
    },
  }),
  working({
    name: "import_answers",
    destructive: false,
    idempotent: true,
    title: "Import answers",
    description: "Seed an empty answer bank from a file: an answers.yml, or the answers.json an export wrote. Refused once the bank has entries; nothing in the file is read again afterwards.",
    givenBy: "user",
    input: z.strictObject({ path: z.string().trim().min(1).max(1000).describe("An absolute path.") }),
    output: z.strictObject({ added: z.number().int() }),
    start: (change, input) => {
      if (answersOf(change.db).length > 0) throw new Refusal("Answers are kept already. An import fills an empty bank; change them on the Answers page.");
      return input.path;
    },
    work: async (path) => readForSeed(path),
    finish: (change, _input, _started, entries) => seedAnswers(change, entries),
  }),
  changing({
    name: "export_answers",
    destructive: false,
    idempotent: true,
    title: "Export answers",
    description: "Write the answer bank as answers.json into a folder, a backup to seed another bank from. A file that is replaced is kept beside it.",
    givenBy: "user",
    input: z.strictObject({ folder: z.string().trim().min(1).max(1000).optional().describe("An absolute path; without one, backup in the user data directory.") }),
    output: z.strictObject({ file: z.string(), entries: z.number().int(), backup: z.string().nullable() }),
    before: (places) => places.dataDir,
    handle: (change, input, dataDir) => exportAnswers(change, dataDir, input.folder),
  }),
];
