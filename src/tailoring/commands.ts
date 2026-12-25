// The commands of documents made on request: ask for a CV and letter for a posting or a job of the
// job list, follow them, open a PDF, make them again, remove them. They need a profile, an approved
// base CV and the writer's model, and no agent or saved search; the work is made.ts's.

import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { approvedBases } from "../basecv/store.ts";
import { changing, reading, type Command } from "../core/command.ts";
import { Refusal } from "../core/refusal.ts";
import { LANGUAGES } from "../jobs/terms.ts";
import { JOB_TYPES } from "../profile/profile.ts";
import { keptProfile } from "../profile/store.ts";
import { keywordsFor, shortlist } from "./from-base.ts";
import { askAgain, askForDocuments, listMade, madeDocuments, madeFile, madeShape, removeMade } from "./made.ts";
import { readPosting, type GivenPosting } from "./read-posting.ts";

const id = z.string().describe("The documents, for example made-3, as make_documents gives them.");
const job = z.string().describe("A job of the job list, for example found-12.");
const postingInput = z.strictObject({
  company: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(60_000).describe("The posting's text as it is on the page, line breaks kept."),
  url: z.url({ protocol: /^https?$/ }).max(2000).optional(),
  place: z.string().trim().min(1).max(200).optional().describe("Where the work is; without it, what the text states."),
  kind: z.enum(JOB_TYPES).optional().describe("Without it, what the title names, else full-time."),
  language: z.enum(LANGUAGES).optional().describe("The language to write in; without it, the posting's own."),
});

type PostingOf = (db: DatabaseSync, job: string, at: Date) => GivenPosting | null;

/** The posting given, or the one of the job named; refused for both, neither, or a job the list does not have. */
function postingIn(db: DatabaseSync, input: { posting?: GivenPosting | undefined; job?: string | undefined }, postingOf: PostingOf, at: Date): GivenPosting {
  if ((input.posting === undefined) === (input.job === undefined)) throw new Refusal("Give either a posting or a job of the job list.");
  const posting = input.posting ?? postingOf(db, input.job!, at);
  if (!posting) throw new Refusal(`There is no job ${input.job} in the list.`);
  return posting;
}

/** The commands, with `postingOf` to look a job of the job list up: the list is another module's, which this one does not know. */
export const madeCommands = (postingOf: PostingOf): readonly Command[] => [
  changing({
    name: "make_documents",
    destructive: false,
    idempotent: false,
    openWorld: true,
    title: "Make a CV and letter",
    description:
      "Write a CV, and a cover letter unless letter is false, for a posting given as text or for a job of the job list, from the approved base CVs. Nothing is applied to. It is written in the background with one or two calls of the writer and the judge; get_made_documents shows how far it is. Refused, saying what is missing, without a profile, an approved base CV or a writer model.",
    givenBy: "both",
    input: z.strictObject({ posting: postingInput.optional(), job: job.optional(), letter: z.boolean().default(true) }),
    output: z.strictObject({ id: z.string() }),
    before: (places) => places,
    handle: (change, input, places) => {
      const posting = postingIn(change.db, input, postingOf, new Date(change.at));
      return { id: askForDocuments(change, places, posting, input.letter, input.job ?? null) };
    },
  }),
  reading({
    name: "match_keywords",
    title: "Match a posting's keywords",
    description: "The skills and tools a posting names, and which of them the closest approved base CV has. Read by code, so no model is asked and nothing is written; the writer may choose another base CV. The base is null while none is approved.",
    givenBy: "both",
    input: z.strictObject({ posting: postingInput.optional(), job: job.optional() }),
    output: z.strictObject({ base: z.strictObject({ id: z.string(), family: z.string(), version: z.number().int() }).nullable(), asked: z.array(z.string()), found: z.array(z.string()) }),
    handle: (db, input) => {
      const posting = postingIn(db, input, postingOf, new Date());
      const profile = keptProfile(db)?.profile;
      const bases = approvedBases(db);
      const base = shortlist(bases, posting.title, posting.text)[0];
      if (!profile || !base) return { base: null, asked: [], found: [] };
      const read = readPosting(posting);
      const { asked, found } = keywordsFor(profile, bases, base, { text: `${posting.title}\n${posting.text}`, company: posting.company, city: read.city, lang: read.posting_language === "de" ? "de" : "en" });
      return { base: { id: base.id, family: base.family, version: base.version }, asked, found };
    },
  }),
  reading({
    name: "list_made_documents",
    title: "Documents made on request",
    description: "The CVs and letters made with make_documents, newest first, or those of one job of the job list.",
    givenBy: "both",
    input: z.strictObject({ job: job.optional() }),
    output: z.strictObject({ made: z.array(madeShape) }),
    handle: (db, input, places) => ({ made: listMade(db, places.dataDir, input.job) }),
  }),
  reading({
    name: "get_made_documents",
    title: "One set of documents",
    description: "How far the documents are, the base CV they were written from, the posting's keywords they cover, the problems the checks and the judge found, and what the posting did not state.",
    givenBy: "both",
    input: z.strictObject({ id }),
    output: z.strictObject({ made: madeShape }),
    handle: (db, input, places) => ({ made: madeDocuments(db, places.dataDir, input.id) }),
  }),
  reading({
    name: "get_made_document",
    title: "Open one of the documents",
    description: "One of the PDFs, as base64.",
    givenBy: "user",
    input: z.strictObject({ id, file: z.string().trim().min(1).max(200) }),
    output: z.strictObject({ file: z.string(), content: z.string() }),
    handle: (db, input, places) => ({ file: input.file, content: readFileSync(madeFile(db, places.dataDir, input.id, input.file)).toString("base64") }),
  }),
  changing({
    name: "make_documents_again",
    destructive: false,
    idempotent: false,
    openWorld: true,
    title: "Make the documents again",
    description: "Write them anew from the base CVs and the profile as they are now. The earlier ones stay until the new ones are there, and stay when writing fails.",
    givenBy: "both",
    input: z.strictObject({ id }),
    output: z.strictObject({ id: z.string() }),
    before: (places) => places,
    handle: (change, input, places) => {
      askAgain(change, places, input.id);
      return { id: input.id };
    },
  }),
  changing({
    name: "remove_made_documents",
    destructive: true,
    idempotent: false,
    title: "Remove the documents",
    description: "Delete a CV and letter made on request, with their files. The job stays in the job list.",
    givenBy: "user",
    input: z.strictObject({ id }),
    output: z.strictObject({ id: z.string() }),
    before: (places) => places.dataDir,
    handle: (change, input, dataDir) => {
      removeMade(change, dataDir, input.id);
      return { id: input.id };
    },
  }),
];
