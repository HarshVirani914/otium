// A job's cover letter shown paragraph by paragraph, for the user to read. Owns that reading
// of the application folder; writing the letter is tailoring's.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { errorMessage } from "../util/error.ts";
import type { Places } from "./command.ts";
import { Refusal } from "./refusal.ts";
import { applicationFor, applyingPlaces, letterIn } from "./work/tailor.ts";

export const paragraphShape = z.strictObject({ index: z.number().int(), heading: z.string(), text: z.string() });

/** A job's cover letter; refused when it has none or it cannot be read. */
export function letterOf(db: DatabaseSync, places: Places, jobId: string): { jobId: string; paragraphs: z.infer<typeof paragraphShape>[] } {
  const application = applicationFor(db, jobId);
  const applying = applyingPlaces(places);
  let paragraphs: z.infer<typeof paragraphShape>[] | null = null;
  try {
    if (application) paragraphs = letterIn(applying, application.folder);
  } catch (error) {
    throw new Refusal(`The letter of ${jobId} cannot be read: ${errorMessage(error)}`);
  }
  if (!paragraphs) throw new Refusal(`Job ${jobId} has no cover letter.`);
  return { jobId, paragraphs };
}
