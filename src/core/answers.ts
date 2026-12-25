// The user's answer bank in the core's database: the entries, saving one, editing, removing, and
// seeding an empty bank from a file. Changed only by the user. Owns the table and its
// events; matching a question to an entry is src/answers/bank.ts. No file of the user data
// directory is read except by a seed.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { AnswersError, checkAnswers, loadAnswers, lookupAnswer, type AnswerEntry } from "../answers/bank.ts";
import { errorMessage } from "../util/error.ts";
import { appendEvent } from "./events.ts";
import { Refusal } from "./refusal.ts";
import type { Change } from "./change.ts";

/** The entries, oldest first. */
export function answersOf(db: DatabaseSync): AnswerEntry[] {
  return (db.prepare("SELECT id, questions, answer FROM core_answers ORDER BY rowid").all() as { id: string; questions: string; answer: string }[]).map((r) => ({
    id: r.id,
    questions: JSON.parse(r.questions) as string[],
    answer: r.answer,
  }));
}

function keep(c: Change, entries: AnswerEntry[], id: string, what: string, from: string | null): void {
  try {
    checkAnswers(entries);
  } catch (error) {
    throw new Refusal(`Not saved: ${errorMessage(error)}`);
  }
  const entry = entries.find((e) => e.id === id);
  if (entry) {
    c.db
      .prepare("INSERT INTO core_answers (id, questions, answer, who, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET questions = excluded.questions, answer = excluded.answer, who = excluded.who, at = excluded.at")
      .run(id, JSON.stringify(entry.questions), entry.answer, c.who, c.at);
  } else c.db.prepare("DELETE FROM core_answers WHERE id = ?").run(id);
  appendEvent(c.db, { subject: { kind: "answer", id }, kind: "answer_changed", who: c.who, reason: c.reason, change: { from, to: what }, at: c.at });
}

const slug = (question: string, taken: Set<string>): string => {
  const base =
    question
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/g, "") || "answer";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
};

/** Saves the user's answer to a flagged question: as a new entry, or as another wording of the entry `id`, which keeps its answer. Refused when the bank answers it already. */
export function saveAnswer(c: Change, input: { question: string; answer: string; id?: string | undefined }): { id: string; created: boolean } {
  const question = input.question.trim();
  const answer = input.answer.trim();
  if (question === "") throw new Refusal("The question is empty.");
  const entries = answersOf(c.db);
  if (lookupAnswer(entries, question, true).status === "answered") throw new Refusal(`The answer bank already answers "${question}".`);
  const wanted = input.id?.trim() ?? "";
  const existing = wanted ? entries.find((e) => e.id === wanted) : undefined;
  if (existing) {
    keep(c, entries.map((e) => (e.id === wanted ? { ...e, questions: [...e.questions, question] } : e)), wanted, `another wording: ${question}`, null);
    return { id: wanted, created: false };
  }
  if (answer === "") throw new Refusal("The answer is empty.");
  if (wanted && !/^[a-z0-9][a-z0-9-]*$/.test(wanted)) throw new Refusal("An id is lower-case letters, digits and dashes.");
  const id = wanted || slug(question, new Set(entries.map((e) => e.id)));
  keep(c, [...entries, { id, questions: [question], answer }], id, `new entry for: ${question}`, null);
  return { id, created: true };
}

/** Changes an entry: its answer, its wordings, or both. Refused for an entry that is not there, an empty answer or a wording another entry has. */
export function editAnswer(c: Change, input: { id: string; answer?: string | undefined; questions?: string[] | undefined }): void {
  const entries = answersOf(c.db);
  const was = entries.find((e) => e.id === input.id);
  if (!was) throw new Refusal(`There is no answer ${input.id}.`);
  const answer = input.answer !== undefined ? input.answer.trim() : was.answer;
  const questions = input.questions !== undefined ? input.questions.map((q) => q.trim()).filter((q) => q !== "") : was.questions;
  if (answer === "") throw new Refusal("The answer is empty.");
  if (questions.length === 0) throw new Refusal("An entry needs at least one question.");
  keep(c, entries.map((e) => (e.id === input.id ? { id: e.id, questions, answer } : e)), input.id, "edited", was.answer === answer ? null : was.answer);
}

/** Removes an entry; the question it answered is unknown again. */
export function removeAnswer(c: Change, id: string): void {
  const entries = answersOf(c.db);
  const was = entries.find((e) => e.id === id);
  if (!was) throw new Refusal(`There is no answer ${id}.`);
  keep(c, entries.filter((e) => e.id !== id), id, "removed", was.answer);
}

/** Reads an answers file (YAML, or the JSON an export wrote) without keeping it. */
export function readForSeed(path: string): AnswerEntry[] {
  if (!isAbsolute(path)) throw new Refusal(`Give the file as an absolute path, not ${path}.`);
  if (!existsSync(path)) throw new Refusal(`There is no file at ${path}.`);
  try {
    return loadAnswers(path);
  } catch (error) {
    if (error instanceof AnswersError) throw new Refusal(error.message);
    throw error;
  }
}

/** Fills an empty bank with the entries of a file; refused once the bank has any. */
export function seedAnswers(c: Change, entries: AnswerEntry[]): { added: number } {
  if (answersOf(c.db).length > 0) throw new Refusal("Answers are kept already. An import fills an empty bank; change them under Profile, What forms ask.");
  for (const entry of entries) keep(c, [...answersOf(c.db), entry], entry.id, "imported from a file", null);
  return { added: entries.length };
}

/** Writes the entries as JSON, a backup to seed another bank from; the file it replaces is kept beside it. */
export function exportAnswers(c: Change, dataDir: string, folder: string | undefined): { file: string; entries: number; backup: string | null } {
  if (folder !== undefined && !isAbsolute(folder)) throw new Refusal(`Give the folder as an absolute path, not ${folder}.`);
  const file = join(folder ?? join(dataDir, "backup"), "answers.json");
  const entries = answersOf(c.db);
  const content = `${JSON.stringify({ answers: entries }, null, 2)}\n`;
  let backup: string | null = null;
  if (existsSync(file)) {
    if (readFileSync(file, "utf8") === content) return { file, entries: entries.length, backup };
    backup = `${file}.before-export-${c.at.replaceAll(":", "-")}`;
    writeFileSync(backup, readFileSync(file));
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  appendEvent(c.db, { subject: { kind: "answer", id: "export" }, kind: "answers_exported", who: c.who, reason: c.reason, change: { from: null, to: `${entries.length} entries into ${file}` }, at: c.at });
  return { file, entries: entries.length, backup };
}

/**
 * Takes the answers of the file earlier versions kept, once, into a bank nobody has changed
 * when the file is there and valid; a file that cannot be read is left alone, so that opening
 * never fails for it, and the user can seed it by hand after repairing it.
 */
export function carryAnswers(db: DatabaseSync, path: string): void {
  if (db.prepare("SELECT 1 FROM core_events WHERE kind IN ('answers_carried', 'answer_changed')").get() || !existsSync(path)) return;
  let entries: AnswerEntry[];
  try {
    entries = loadAnswers(path);
  } catch {
    return;
  }
  const insert = db.prepare("INSERT INTO core_answers (id, questions, answer, who, at) VALUES (?, ?, ?, 'migration', ?)");
  const at = new Date().toISOString();
  for (const e of entries) insert.run(e.id, JSON.stringify(e.questions), e.answer, at);
  appendEvent(db, { subject: { kind: "answer", id: "carry" }, kind: "answers_carried", who: "cli", reason: "the answers.yml of an earlier version", change: { from: null, to: `${entries.length} entries from ${path}` }, at });
}
