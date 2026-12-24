// What was written for one job, to be read: its PDFs from the application folder, one file's bytes
// and the letter's paragraphs. Owns those commands; it changes nothing.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { readLetter, type Paragraph } from "../tailoring/letter.ts";
import { filesOf, fileShape, pdfsIn } from "../tailoring/pdfs.ts";
import { errorMessage } from "../util/error.ts";
import { reading, type Command, type Places } from "./command.ts";
import { Refusal } from "./refusal.ts";
import { ledgerJob } from "./ledger.ts";
import { jobRecord } from "./stages.ts";
import { applicationFor, applyingPlaces } from "./work/tailor.ts";

/** The real paths of the job's PDFs by name; none before it is tailored. */
function pdfsOf(db: DatabaseSync, places: Places, jobId: string): Map<string, string> {
  jobRecord(db, jobId);
  // The ledger row keeps the folder after the run's record is gone, so an old job still shows its documents.
  const folder = applicationFor(db, jobId)?.folder ?? ledgerJob(db, jobId).folder.replace(/^applications\//, "");
  return folder ? pdfsIn(join(applyingPlaces(places).paths.dataDir, "applications"), folder) : new Map();
}

/** A job's cover letter; refused when it has none or it cannot be read. */
function letterOf(db: DatabaseSync, places: Places, jobId: string): { jobId: string; paragraphs: Paragraph[] } {
  const application = applicationFor(db, jobId);
  let paragraphs: Paragraph[] | null = null;
  try {
    if (application) paragraphs = readLetter(places.dataDir, application.folder);
  } catch (error) {
    throw new Refusal(`The letter of ${jobId} cannot be read: ${errorMessage(error)}`);
  }
  if (!paragraphs) throw new Refusal(`Job ${jobId} has no cover letter.`);
  return { jobId, paragraphs };
}

const jobId = z.string().regex(/^job-\d+$/, "a job id, such as job-3");

export const JOB_DOCUMENT_COMMANDS: readonly Command[] = [
  reading({
    name: "list_job_documents",
    title: "A job's documents",
    description: "The PDFs written for a job: its CV, its cover letter and any other in its application folder.",
    givenBy: "user",
    input: z.strictObject({ job_id: jobId }),
    output: z.strictObject({ files: z.array(fileShape) }),
    handle: (db, input, places) => ({ files: filesOf(pdfsOf(db, places, input.job_id)) }),
  }),
  reading({
    name: "get_job_document",
    title: "Open a job's document",
    description: "One of the PDFs written for a job, as base64.",
    givenBy: "user",
    input: z.strictObject({ job_id: jobId, file: z.string().trim().min(1).max(200) }),
    output: z.strictObject({ file: z.string(), content: z.string() }),
    handle: (db, input, places) => {
      const path = pdfsOf(db, places, input.job_id).get(input.file);
      if (!path) throw new Refusal(`${input.job_id} has no document ${input.file}.`);
      return { file: input.file, content: readFileSync(path).toString("base64") };
    },
  }),
  reading({
    name: "get_letter",
    title: "A job's cover letter",
    description: "The paragraphs of a job's cover letter.",
    givenBy: "both",
    input: z.strictObject({ job_id: z.string().describe("The job, for example job-3.") }),
    output: z.strictObject({ jobId: z.string(), paragraphs: z.array(z.strictObject({ index: z.number().int(), heading: z.string(), text: z.string() })) }),
    handle: (db, input, places) => letterOf(db, places, input.job_id),
  }),
];
