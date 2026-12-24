// The commands of the job list: finding jobs in it, keeping its filters as a saved search, one job with its text, hiding
// one, and asking for a read now. They need a profile only for the saved searches, and no run, model, agent or CV.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { changing, reading, type Command, type Places } from "../core/command.ts";
import { Refusal } from "../core/refusal.ts";
import { askFor, entryOf, sourceState } from "../core/source-state.ts";
import { loadSearch } from "../discovery/search.ts";
import { loadPipelineConfig, type Site } from "../pacing/config.ts";
import { SiteLimits } from "../pacing/limits.ts";
import { jobFiltersShape, profileShape, savedSearchShape, type SavedSearch } from "../profile/profile.ts";
import { keptProfile, saveProfile } from "../profile/store.ts";
import { Settings } from "../settings/store.ts";
import { cardShape, findJobs, findShape, foundJob, foundShape, numberOf } from "./find.ts";
import { matchFound } from "./fits.ts";
import { hideFound } from "./job-list.ts";
import { configuredSources, type Configured } from "./sources.ts";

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

/** A source read this lately has nothing new, and its host is not asked again for it. */
const JUST_READ_MS = 10 * 60_000;

/** Why a portal is not read now, and when it can be. */
function portalLeftOut(places: Places, configured: Configured, site: Site, now: Date): { why: string; from: string | null } {
  const stop = configured.stops.get(site);
  if (stop) return { why: stop.why, from: stop.until };
  const settings = Settings.open(places.dataDir);
  const limits = new SiteLimits(places.stateDb, () => now);
  try {
    const { cap, remaining, freeAt } = limits.view(loadPipelineConfig(settings), site).searchViews;
    if (remaining === 0) return { why: `its ${cap} searches of the last 24 hours are used`, from: freeAt };
    return { why: "an agent reads it during a run", from: null };
  } finally {
    limits.close();
    settings.close();
  }
}

/** Asks for a read of every source that is switched on and was not just read; returns their names. */
export function askWhatIsDue(db: DatabaseSync, configured: Configured, at: string): string[] {
  const justRead = new Date(Date.parse(at) - JUST_READ_MS).toISOString();
  const due = configured.sources.map((s) => sourceState(db, entryOf(s), configured)).filter((s) => s.state === "on" && (s.lastReadAt === null || s.lastReadAt <= justRead)).map((s) => s.key);
  askFor(db, due);
  return due;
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
      const found = foundJob(db, input.id, ready(db, places, now).searches, now);
      if (!found) throw new Refusal(`There is no job ${input.id} in the list.`);
      return found;
    },
  }),
  changing({
    name: "save_search",
    destructive: false,
    idempotent: false,
    title: "Save a search",
    description: "Keep filters of search_jobs as a saved search, which then shows the jobs they leave. Its text is also what the sources are asked for. It never applies to a job.",
    givenBy: "user",
    input: z.strictObject({ name: savedSearchShape.shape.name, filters: jobFiltersShape }),
    output: z.strictObject({ id: z.string() }),
    handle: (change, { name, filters }) => {
      if (Object.keys(filters).every((f) => f === "include_unknown")) throw new Refusal("There is nothing to save: choose a filter or type what to look for first.");
      const kept = keptProfile(change.db);
      const profile = kept?.profile ?? profileShape.parse({});
      const same = profile.searches.find((s) => s.name.toLowerCase() === name.toLowerCase());
      if (same) throw new Refusal(`There is already a search called "${same.name}". Give this one another name.`);
      const search = savedSearchShape.parse({
        name,
        filters,
        queries: filters.text ? [filters.text.slice(0, 100)] : [],
        places: filters.place ? [filters.place] : [],
        // The sources of one country are asked only for searches in it.
        country: profile.searches.find((s) => s.country !== "")?.country ?? profile.forms.country,
        jobTypes: filters.kinds ?? [],
        levels: filters.levels ?? [],
        workplace: filters.work_modes ?? [],
        postedWithinDays: filters.posted_within_days ?? null,
      });
      saveProfile(change, { ...profile, searches: [...profile.searches, search] }, kept?.version ?? 0);
      return { id: keptProfile(change.db)!.profile.searches.at(-1)!.id };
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
  changing({
    name: "search_now",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Search now",
    description:
      "Read the Bundesagentur and the company boards into the job list at once, or only the sources named, whether they are due or not. Says which are read and which are left out, why, and from when they can be read. The service reads them, so when it is not running they wait until it starts.",
    givenBy: "both",
    input: z.strictObject({ sources: z.array(z.string()).min(1).max(1000).optional().describe("The sources, as list_sources names them; without it, all of them.") }),
    output: z.strictObject({ reading: z.array(z.string()), leftOut: z.array(z.strictObject({ source: z.string(), why: z.string(), from: z.string().nullable() })) }),
    before: (places, now, db) => {
      const configured = configuredSources(db, places, now);
      return { configured, portals: new Map(configured.portals.map((site) => [site as string, portalLeftOut(places, configured, site, now)])) };
    },
    handle: (change, input, { configured, portals }) => {
      if (configured.search.saved.length === 0) throw new Refusal("No saved search is switched on. Add or switch one on under Searches on the Profile page.");
      const states = new Map(configured.sources.map(entryOf).map((s) => [s.key, sourceState(change.db, s, configured)]));
      const wanted = input.sources ?? [...portals.keys(), ...states.keys()];
      for (const key of wanted) if (!states.has(key) && !portals.has(key)) throw new Refusal(`There is no source ${key}.`);
      const justRead = new Date(Date.parse(change.at) - JUST_READ_MS).toISOString();
      const leftOut = wanted.flatMap((source) => {
        const portal = portals.get(source);
        if (portal) return [{ source, ...portal }];
        const { state, why, lastReadAt } = states.get(source)!;
        if (state !== "on") return input.sources || state === "paused" ? [{ source, why: why ?? "switched off", from: null }] : [];
        return lastReadAt !== null && lastReadAt > justRead ? [{ source, why: "read less than 10 minutes ago", from: new Date(Date.parse(lastReadAt) + JUST_READ_MS).toISOString() }] : [];
      });
      const out = new Set(leftOut.map((l) => l.source));
      const reading = [...new Set(wanted)].filter((key) => !out.has(key) && states.get(key)?.state === "on");
      askFor(change.db, reading);
      return { reading, leftOut };
    },
  }),
];
