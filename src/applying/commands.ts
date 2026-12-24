// The commands of applications asked for by hand: apply to one job with documents that are there
// already, and follow what was asked for. They need an agent, a profile and answers, and no Autopilot,
// saved search or base CV; the work is asked.ts's and from there the applying stages'.

import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { reading, working, type Command, type Places } from "../core/command.ts";
import { incoming, pagesOf } from "../core/documents.ts";
import { Refusal } from "../core/refusal.ts";
import { LANGUAGES, roleType } from "../jobs/terms.ts";
import { JOB_TYPES } from "../profile/profile.ts";
import { environmentOf } from "../settings/environment.ts";
import { Settings } from "../settings/store.ts";
import { askedShape, askForApplication, listAsked, type AskedPosting, type Enter } from "./asked.ts";
import { applyNeeds } from "./needs.ts";
import { applyOrigins } from "./runbook.ts";

/** Documents another module made, by where they are, and the posting they were made for. */
export interface MadeSet {
  cv: string;
  letter: string | null;
  letterHtml: string | null;
  /** The job of the job list they were made for, else the posting itself; null when no address was given. */
  job: string | null;
  posting: AskedPosting | null;
}

/** What the commands take from the rest of Otium, which this module does not know. */
export interface ApplyKit {
  enter: Enter;
  /** A job of the job list; null when there is none, refused when it is closed. */
  listed(db: DatabaseSync, job: string, at: Date): AskedPosting | null;
  /** A set of documents made for a posting; refused when there is none or it is not ready. */
  made(db: DatabaseSync, dataDir: string, id: string): MadeSet;
  /** The jobs that wait for a job board, and why. */
  waiting(db: DatabaseSync, places: Places, at: Date): { jobId: string; why: string }[];
}

const postingInput = z.strictObject({
  url: z.url({ protocol: /^https?$/ }).max(2000).describe("The application form, or the page of the posting that leads to it."),
  company: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(200),
  place: z.string().trim().min(1).max(200).optional(),
  kind: z.enum(JOB_TYPES).optional().describe("Without it, what the title names, else full-time."),
  language: z.enum(LANGUAGES).optional().describe("The language the posting is written in; form answers and document names follow it."),
});
const pdf = z.strictObject({ content: z.string().max(15_000_000).optional().describe("The PDF as base64."), path: z.string().trim().min(1).max(1000).optional().describe("The absolute path of a PDF on this computer.") });
type Pdf = z.output<typeof pdf>;

const read = (given: Pdf, name: string) => incoming(given.path === undefined ? { ...given, file: name } : given);

/** The commands, with what they take from the job list, the documents and the pipeline's stages. */
export const applyCommands = (kit: ApplyKit): readonly Command[] => [
  working({
    name: "apply_to_job",
    destructive: true,
    idempotent: true,
    openWorld: true,
    title: "Apply to a job",
    description:
      "Apply to one job with documents that are there already: PDFs you give, or a set make_documents made. The job is an address with its company and title, a job of the job list, or the one the set was made for. An agent sends it in the background, one application at a time in the order asked, whether Autopilot is on or off; it is not counted in Autopilot's daily number, but a job board's cap holds. Nothing is scored: asking is the decision. A role that is in the ledger already is refused, and asking twice gives the same application. Refused, saying what is missing, without an agent, a profile or answers.",
    givenBy: "user",
    input: z.strictObject({
      posting: postingInput.optional(),
      job: z.string().optional().describe("A job of the job list, for example found-12."),
      documents: z.strictObject({ made: z.string().optional().describe("A set of make_documents, for example made-3."), cv: pdf.optional(), letter: pdf.optional() }),
    }),
    output: z.strictObject({ id: z.string(), already: z.boolean().describe("True when it was asked for before and is still under way."), warnings: z.array(z.string()) }),
    start: (change, input, places) => {
      const needs = applyNeeds(change.db, places.dataDir);
      if (needs.length > 0) throw new Refusal(needs.map((n) => `${n.what} ${n.fix}`).join(" "));
      const { made: madeId, cv, letter } = input.documents;
      if (madeId !== undefined && (cv || letter)) throw new Refusal("Give either a made set of documents or your own PDFs, not both.");
      const made = madeId === undefined ? null : kit.made(change.db, places.dataDir, madeId);
      if (!made && !cv) throw new Refusal("Give the CV to send: your own PDF, or a set of documents made for the job.");
      if (input.posting && input.job !== undefined) throw new Refusal("Give either a posting or a job of the job list, not both.");
      const job = input.job ?? (input.posting ? null : (made?.job ?? null));
      const listed = job === null ? null : kit.listed(change.db, job, new Date(change.at));
      if (job !== null && !listed) throw new Refusal(`There is no job ${job} in the list.`);
      const given = input.posting && { ...input.posting, kind: input.posting.kind ?? roleType(input.posting), language: input.posting.language ?? made?.posting?.language ?? null, warnings: [] };
      const posting: AskedPosting | null = given ?? listed ?? made?.posting ?? null;
      if (!posting) throw new Refusal("Give the address to apply at: a posting or a job of the job list.");
      const files = made
        ? { cv: { file: "cv.pdf", content: readFileSync(made.cv) }, letter: made.letter === null ? null : { file: "cover-letter.pdf", content: readFileSync(made.letter) } }
        : { cv: read(cv!, "cv.pdf"), letter: letter ? read(letter, "cover-letter.pdf") : null };
      const settings = Settings.open(places.dataDir);
      try {
        const env = environmentOf(places, settings);
        return { posting, files, letterHtml: made?.letterHtml ? readFileSync(made.letterHtml) : null, places: { dataDir: places.dataDir, runbooksDir: env["AUTOPILOT_RUNBOOKS"] || "runbooks", origins: applyOrigins(env) } };
      } finally {
        settings.close();
      }
    },
    // A PDF that cannot be read must be refused now, not when the agent uploads it.
    work: async (started) => {
      for (const file of [started.files.cv, started.files.letter]) if (file) await pagesOf(file.file, file.content);
      return started;
    },
    finish: (change, _input, _started, { posting, files, letterHtml, places }) => ({
      ...askForApplication(change, places, posting, { cv: files.cv.content, letter: files.letter?.content ?? null, letterHtml }, kit.enter),
      warnings: posting.warnings,
    }),
  }),
  reading({
    name: "list_asked_applications",
    title: "Applications asked for by hand",
    description: "The applications asked for with apply_to_job, in the order they are worked: where each stands, why one waits, and what your saved searches would have left it out for.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ applications: z.array(askedShape) }),
    handle: (db, _input, places, now) => ({ applications: listAsked(db, kit.waiting(db, places, now)) }),
  }),
];
