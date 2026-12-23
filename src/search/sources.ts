// Where Search looks: every source the settings, the saved searches and the company list name, with
// what reading one needs. Owns putting that together, for a run, the background reading and the
// list of sources alike; reading is the sources' own.

import type { DatabaseSync } from "node:sqlite";

import { loadCollection } from "../collect/set.ts";
import { searchOf } from "../core/search-of.ts";
import { portalSites } from "../core/portal-searches.ts";
import { runSources, sourceKey } from "../core/sources/list.ts";
import type { Source } from "../core/sources/source.ts";
import { titlePasses } from "../discovery/filters.ts";
import type { HostLimiter } from "../discovery/limiter.ts";
import type { AdapterContext } from "../discovery/posting.ts";
import { isBoardSystem, loadManual } from "../discovery/registry.ts";
import type { SearchConfig } from "../discovery/search.ts";
import { loadPipelineConfig, type Site } from "../pacing/config.ts";
import { PERIOD_MS, SiteLimits } from "../pacing/limits.ts";
import type { SettingsReader } from "../settings/source.ts";
import { Settings } from "../settings/store.ts";
import { foundBoards } from "./companies.ts";

/** Where Search finds the user's settings and the portals' counts. */
export interface SearchPlaces {
  dataDir: string;
  env: Record<string, string | undefined>;
  stateDb: string;
  /** Where the collected set of the scheduled collection is downloaded to. */
  collectedPath: string;
}

export interface Stop {
  why: string;
  /** When the portal can be read again. */
  until: string;
}

export interface Configured {
  /** The settings with every enabled saved search, applied for or only shown. */
  search: SearchConfig;
  /** The sources the pipeline reads itself. */
  sources: Source[];
  /** The portals an agent reads. */
  portals: Site[];
  /** The portals a reported block holds back for a day. */
  stops: Map<Site, Stop>;
  /** The names of the sources the user can remove. */
  removable: Set<string>;
  /** Why the company list grew by a board, by the board's name. */
  foundBy: Map<string, string>;
}

/** The sources to read under this search, with what the collected set gives, if any. */
export function sourcesOf(db: DatabaseSync, settings: SettingsReader, search: SearchConfig, collected: Parameters<typeof runSources>[2] = null): Source[] {
  return runSources(search, [...loadManual(settings).entries, ...foundBoards(db)], collected);
}

/** Why each stopped portal is stopped: a block an agent reported holds it for a day. */
export function portalStops(places: SearchPlaces, settings: Settings, portals: Site[], now: Date): Map<Site, Stop> {
  const limits = new SiteLimits(places.stateDb, () => now);
  try {
    const config = loadPipelineConfig(settings);
    return new Map(
      portals.flatMap((site) => {
        const stop = limits.view(config, site).stopped;
        return stop ? [[site, { why: `stopped for 24 hours: ${stop.kind}, ${stop.detail}`, until: new Date(Date.parse(stop.at) + PERIOD_MS).toISOString() }] as const] : [];
      }),
    );
  } finally {
    limits.close();
  }
}

/** Every source there is to read, switched off and paused ones included. Throws when a setting cannot be read. */
export function configuredSources(db: DatabaseSync, places: SearchPlaces, now: Date): Configured {
  const settings = Settings.open(places.dataDir);
  try {
    // Shown before a profile exists too, so a missing profile or search here is not an error.
    const search = searchOf(settings, places.dataDir, "all");
    const portals = portalSites(search);
    const found = foundBoards(db);
    const own = [...search.sources.filter((s) => isBoardSystem(s.system)), ...loadManual(settings).entries];
    return {
      search,
      sources: sourcesOf(db, settings, search, loadCollection(places.collectedPath, now).set),
      portals,
      stops: portalStops(places, settings, portals, now),
      removable: new Set([...own, ...found].map(sourceKey)),
      foundBy: new Map(found.map((b) => [sourceKey(b), b.why])),
    };
  } finally {
    settings.close();
  }
}

/** What an adapter is given to read a source under these settings. */
export function readContext(search: SearchConfig, limiter: HostLimiter, apis: AdapterContext["apis"], now: Date, stored: AdapterContext["stored"]): AdapterContext {
  return {
    limiter,
    apis,
    now,
    stored,
    detailMaxAgeDays: search.detailMaxAgeDays,
    // The Bundesagentur takes 0 to 100 days.
    search: { relevant: (title) => titlePasses(title, search), publishedWithinDays: Math.min(100, search.freshnessDays), maxPages: search.bundesagenturMaxPages },
  };
}
