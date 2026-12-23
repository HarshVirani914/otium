// The commands of the job list: finding jobs in it, one job with its text, and hiding one. They need
// a profile only for the saved searches, and no run, model, agent or CV.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { changing, reading, type Command, type Places } from "../core/command.ts";
import { Refusal } from "../core/refusal.ts";
import { loadSearch } from "../discovery/search.ts";
import type { SavedSearch } from "../profile/profile.ts";
import { keptProfile } from "../profile/store.ts";
import { Settings } from "../settings/store.ts";
import { cardShape, findJobs, findShape, foundJob, foundShape, numberOf } from "./find.ts";
import { matchFound } from "./fits.ts";
import { hideFound } from "./job-list.ts";

const foundId = z.string().describe("The job, for example found-12, as search_jobs gives it.");

/** Brings the matches up to date and says what the list is read by. */
function ready(db: DatabaseSync, places: Places, now: Date): { searches: SavedSearch[]; keepDays: number } {
  const settings = Settings.open(places.dataDir);
  try {
    const profile = keptProfile(db)?.profile;
    if (profile) matchFound(db, settings, profile, now);
    return { searches: profile?.searches ?? [], keepDays: loadSearch(settings).keepDays };
  } finally {
    settings.close();
  }
}

export const JOB_LIST_COMMANDS: readonly Command[] = [
  reading({
    name: "search_jobs",
    title: "Search the job list",
    description:
      "Every job found, once, newest first, by any filters together. `unknown` counts the jobs that pass everything else but do not state a filter's fact (include_unknown keeps them), `removed` what each filter alone took away, and `options` what each choice would leave. A job leaves the list when no source has it any more.",
    givenBy: "both",
    input: findShape,
    output: foundShape,
    handle: (db, input, places, now) => findJobs(db, input, ready(db, places, now), now),
  }),
  reading({
    name: "get_found_job",
    title: "One job of the list",
    description: "A job with its text, every link, and for each saved search why it does not fit, or null when it does.",
    givenBy: "both",
    input: z.strictObject({ id: foundId }),
    output: z.strictObject({ job: cardShape, text: z.string(), open: z.boolean(), fits: z.array(z.strictObject({ search: z.string(), reason: z.string().nullable() })) }),
    handle: (db, input, places, now) => {
      ready(db, places, now);
      const found = foundJob(db, input.id);
      if (!found) throw new Refusal(`There is no job ${input.id} in the list.`);
      return found;
    },
  }),
  changing({
    name: "hide_found_job",
    destructive: false,
    idempotent: true,
    title: "Hide a job",
    description: "Take a job out of the list, or with hidden false put it back. It stays hidden when it is read again.",
    givenBy: "user",
    input: z.strictObject({ id: foundId, hidden: z.boolean() }),
    output: z.strictObject({ id: z.string(), hidden: z.boolean() }),
    handle: (change, input) => {
      const number = numberOf(input.id);
      if (number === null || !hideFound(change.db, number, input.hidden)) throw new Refusal(`There is no job ${input.id} in the list.`);
      return input;
    },
  }),
];
