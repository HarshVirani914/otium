// The commands of the job list: finding jobs in it, keeping its filters as a saved search, one job with its text, hiding
// one, and asking for a read now. They need a profile only for the saved searches, and no model or CV; only a portal needs an agent.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { changing, reading, type Command, type Places } from "../core/command.ts";
import { Refusal } from "../core/refusal.ts";
import { askFor, entryOf, portalEntry, sourceState } from "../core/source-state.ts";
import { loadSearch } from "../discovery/search.ts";
import type { Site } from "../pacing/config.ts";
import { jobFiltersShape, profileShape, savedSearchShape, type SavedSearch } from "../profile/profile.ts";
import { keptProfile, saveProfile } from "../profile/store.ts";
import { partOff } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";
import { countSearch, countShape } from "./count.ts";
import { cardShape, findJobs, findShape, foundJob, foundShape, numberOf } from "./find.ts";
import { matchFound } from "./fits.ts";
import { skillsAsked } from "./demand.ts";
import { hideFound } from "./job-list.ts";
import { unreadable } from "./portals.ts";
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

const WEEK_MS = 7 * 86_400_000;

type LeftOut = { why: string; from: string | null };

function refuseWhenOff(places: Places): void {
  const settings = Settings.open(places.dataDir);
  try {
    const off = partOff(settings, "search");
    if (off) throw new Refusal(`${off.what} ${off.fix}`);
  } finally {
    settings.close();
  }
}

/** What keeps each portal that is on the list from being read now; one an agent will read is left out. */
function portalsHeldBack(places: Places, configured: Configured, now: Date): Map<string, LeftOut> {
  const settings = Settings.open(places.dataDir);
  try {
    const agent = String(settings.get("agent.start"));
    if (agent === "" || agent === "none") return new Map(configured.portals.map((site) => [site, { why: "an agent reads it, and no agent is set to start (Settings, agent.start)", from: null }]));
    return unreadable(places, settings, configured.portals, now);
  } finally {
    settings.close();
  }
}

const allEntries = (configured: Configured) => [...configured.portals.map(portalEntry), ...configured.sources.map(entryOf)];

/** Asks for a read of every source that is switched on and was not just read; returns their names. */
export function askWhatIsDue(db: DatabaseSync, configured: Configured, at: string): string[] {
  const justRead = new Date(Date.parse(at) - JUST_READ_MS).toISOString();
  const due = allEntries(configured).map((s) => sourceState(db, s, configured)).filter((s) => s.state === "on" && (s.lastReadAt === null || s.lastReadAt <= justRead)).map((s) => s.key);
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
    name: "count_search",
    title: "How many jobs a search would fit",
    description: "Count the open jobs of the list that a saved search would fit, before it is saved or switched on, and what rules out the others with a fitting title. Saves nothing.",
    givenBy: "both",
    input: z.strictObject({ search: savedSearchShape.extend({ name: z.string().max(80).default("") }).describe("The search as the profile keeps it; what is left out takes its default.") }),
    output: countShape,
    handle: (db, { search }, places, now) => {
      const settings = Settings.open(places.dataDir);
      try {
        return countSearch(db, settings, keptProfile(db)?.profile ?? profileShape.parse({}), search, loadSearch(settings).keepDays, now);
      } finally {
        settings.close();
      }
    },
  }),
  reading({
    name: "count_skills_asked",
    title: "Which of your skills are asked for",
    description: "How many of the open jobs found in the last seven days that fit a saved search name each skill of the profile. Read by code from the job list; a skill the profile lacks is not listed.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ jobs: z.number().int().describe("How many jobs were looked at."), skills: z.array(z.strictObject({ skill: z.string(), jobs: z.number().int() })) }),
    handle: (db, _input, places, now) => {
      ready(db, places, now);
      return skillsAsked(db, keptProfile(db)?.profile.skills ?? [], new Date(now.getTime() - WEEK_MS).toISOString());
    },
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
      "Read every source that is switched on into the job list at once, or only the sources named, whether they are due or not. Says which are read and which are left out, why, and from when they can be read. The service reads the Bundesagentur and the company boards, and starts an agent for the portals, so when it is not running they wait until it starts.",
    givenBy: "both",
    input: z.strictObject({ sources: z.array(z.string()).min(1).max(1000).optional().describe("The sources, as list_sources names them; without it, all of them.") }),
    output: z.strictObject({ reading: z.array(z.string()), leftOut: z.array(z.strictObject({ source: z.string(), why: z.string(), from: z.string().nullable() })) }),
    before: (places, now, db) => {
      const configured = configuredSources(db, places, now);
      refuseWhenOff(places);
      return { configured, held: portalsHeldBack(places, configured, now) };
    },
    handle: (change, input, { configured, held }) => {
      if (configured.search.saved.length === 0) throw new Refusal("No saved search is switched on. Add or switch one on under Jobs, Saved searches.");
      const states = new Map(allEntries(configured).map((s) => [s.key, sourceState(change.db, s, configured)]));
      const wanted = input.sources ?? [...states.keys()];
      for (const key of wanted) if (!states.has(key)) throw new Refusal(`There is no source ${key}.`);
      const justRead = new Date(Date.parse(change.at) - JUST_READ_MS).toISOString();
      const leftOut = wanted.flatMap((source) => {
        const { state, why, lastReadAt } = states.get(source)!;
        if (state !== "on") return input.sources || state === "paused" ? [{ source, why: why ?? "switched off", from: configured.stops.get(source as Site)?.until ?? null }] : [];
        const back = held.get(source);
        if (back) return [{ source, ...back }];
        return lastReadAt !== null && lastReadAt > justRead ? [{ source, why: "read less than 10 minutes ago", from: new Date(Date.parse(lastReadAt) + JUST_READ_MS).toISOString() }] : [];
      });
      const out = new Set(leftOut.map((l) => l.source));
      const reading = [...new Set(wanted)].filter((key) => !out.has(key) && states.get(key)?.state === "on");
      askFor(change.db, reading);
      return { reading, leftOut };
    },
  }),
];
