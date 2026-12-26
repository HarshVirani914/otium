// Builds the acceptance run's three configs from FIXED inputs, never the user's, so the
// verdict does not change when the user tunes their own: fixtures/search.yml (a frozen
// copy) and examples/user-data/pipeline.yml. The result reads only the mock site, with
// every mock posting taken, the scenario's LinkedIn cap and short pacing.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { parse, stringify } from "yaml";

import { DISCOVERY_SOURCES } from "../mock-site/discovery.ts";
import { SITES, WEEKDAYS } from "../pacing/config.ts";
import type { SavedSearch } from "../profile/profile.ts";
import { ACCEPTANCE_LINKEDIN_CAP, SCENARIO_RUN_KEYS } from "./scenario.ts";

/** The mailbox ATS accounts are created with in the acceptance run; the fake Mailflare reads it. */
export const ACCEPTANCE_MAILBOX = "autopilot@mailflare.mock";

/** The one saved search of the acceptance user: every mock posting's topic, any kind of job, and the longest window, since the board postings carry fixed dates. */
export const ACCEPTANCE_SEARCH: SavedSearch = {
  id: "acceptance",
  name: "Acceptance",
  enabled: true,
  mode: "show-and-apply",
  // One query: the mock portals list everything.
  queries: ["Werkstudent KI"],
  keywords: ["AI", "ML", "KI", "Machine Learning", "Data Science", "NLP", "LLM", "Python", "Software", "Engineer", "Frontend", "Computer Vision", "Robotics"],
  excluded: [],
  places: ["Nuremberg", "Nürnberg", "Berlin", "Munich", "München", "Hamburg", "Hof"],
  country: "Germany",
  remote: true,
  workplace: [],
  jobTypes: [],
  levels: [],
  postedWithinDays: 365,
  dailyShare: null,
};

type Doc = Record<string, unknown>;

function record(value: unknown): Doc {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Doc) : {};
}

export function acceptanceSearch(realYaml: string): Doc {
  const doc = record(parse(realYaml));
  doc["sources"] = DISCOVERY_SOURCES.map((s) => ({ ...s }));
  doc["bundesagentur"] = { on: false };
  doc["job_boards"] = { sites: [...SITES] };
  // The mock night judges the agent, not the match: every tailored job goes on.
  doc["match"] = { apply_from: 0, ask_from: 0, gap_tolerance: 100 };
  return doc;
}

export function acceptancePipeline(realYaml: string): Doc {
  const doc = record(parse(realYaml));
  const caps = record(doc["caps"]);
  doc["caps"] = { ...caps, linkedin: { ...record(caps["linkedin"]), applications: ACCEPTANCE_LINKEDIN_CAP } };
  // Every mock posting is taken on any day: the criteria need each of them, whatever it scores.
  doc["autopilot"] = { daily: Math.max(SCENARIO_RUN_KEYS.length, 15), at_a_time: 3, min_score: 0, days: [...WEEKDAYS] };
  doc["pacing"] = { min_gap_seconds: 5, max_gap_seconds: 15 };
  doc["accounts"] = { address: ACCEPTANCE_MAILBOX, reserve: null };
  return doc;
}

export interface AcceptancePaths {
  search: string;
  pipeline: string;
  companies: string;
}

/** Writes the three configs into `dir` from the real search.yml and pipeline.yml; returns their paths. */
export function writeAcceptanceConfigs(dir: string, real: { search: string; pipeline: string }): AcceptancePaths {
  mkdirSync(dir, { recursive: true });
  const paths = { search: join(dir, "search.yml"), pipeline: join(dir, "pipeline.yml"), companies: join(dir, "companies.yml") };
  const header = "# Written by src/acceptance/config.ts for the acceptance run (docs/contributing/acceptance.md); not the user's config.\n";
  writeFileSync(paths.search, header + stringify(acceptanceSearch(readFileSync(real.search, "utf8"))));
  // pipeline.yml may be missing: the defaults then take the acceptance changes.
  let pipeline = "";
  try {
    pipeline = readFileSync(real.pipeline, "utf8");
  } catch {
    pipeline = "";
  }
  writeFileSync(paths.pipeline, header + stringify(acceptancePipeline(pipeline)));
  writeFileSync(paths.companies, `${header}companies: []\n`);
  return paths;
}
