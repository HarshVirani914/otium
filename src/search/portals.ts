// The portals an agent reads for Search: which are switched on, what a reading of them costs, what
// keeps one from being read now and which are due. Owns those questions only; the queries are the saved
// searches', the counts are the pacing's, and handing a read to an agent is not done here.

import type { DatabaseSync } from "node:sqlite";

import { sessionProblem } from "../boards/session.ts";
import { searchOf } from "../core/search-of.ts";
import { askedFor, dueAt, isRead } from "../core/source-state.ts";
import type { SearchConfig } from "../discovery/search.ts";
import { loadPipelineConfig, SITES, type PipelineConfig, type Site } from "../pacing/config.ts";
import { PERIOD_MS, SiteLimits } from "../pacing/limits.ts";
import type { SettingsReader } from "../settings/source.ts";
import { partOff } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";

/** Where the portals' counts and their last seen logins are. */
export interface PortalPlaces {
  dataDir: string;
  stateDb: string;
  sessionsPath: string;
}

/** The portals to read, in the order they were switched on. */
export const portalSites = (search: SearchConfig): Site[] => (search.queries.length > 0 ? search.portals : []);

/** What the sources are asked, and how many of each portal's daily searches one reading of them all takes. */
export function askedOf(search: SearchConfig, pacing: PipelineConfig) {
  return {
    queries: search.queries.map(({ query, location, searches }) => ({ query, location, searches })),
    portals: portalSites(search).map((site) => ({ site, searches: search.queries.length, cap: pacing.caps[site].search })),
  };
}

export interface Stop {
  why: string;
  /** When the portal can be read again. */
  until: string;
}

function withLimits<T>(places: Pick<PortalPlaces, "stateDb">, now: Date, read: (limits: SiteLimits) => T): T {
  const limits = new SiteLimits(places.stateDb, () => now);
  try {
    return read(limits);
  } finally {
    limits.close();
  }
}

/** Why each stopped portal is stopped: a block an agent reported holds it for a day. */
export function portalStops(places: Pick<PortalPlaces, "stateDb">, settings: SettingsReader, portals: Site[], now: Date): Map<Site, Stop> {
  const config = loadPipelineConfig(settings);
  return withLimits(places, now, (limits) =>
    new Map(
      portals.flatMap((site) => {
        const stop = limits.view(config, site).stopped;
        return stop ? [[site, { why: `stopped for 24 hours: ${stop.kind}, ${stop.detail}`, until: new Date(Date.parse(stop.at) + PERIOD_MS).toISOString() }] as const] : [];
      }),
    ),
  );
}

/** What keeps each portal from being read now, and from when it can be; one that can be read is left out. */
export function unreadable(places: PortalPlaces, settings: SettingsReader, portals: Site[], now: Date): Map<Site, { why: string; from: string | null }> {
  const config = loadPipelineConfig(settings);
  const stops = portalStops(places, settings, portals, now);
  const problem = (site: Site): { why: string; from: string | null } | null => {
    const stop = stops.get(site);
    if (stop) return { why: stop.why, from: stop.until };
    const { cap, remaining, freeAt } = withLimits(places, now, (limits) => limits.view(config, site)).searchViews;
    if (remaining !== null && remaining <= 0) return { why: `its ${cap} searches of the last 24 hours are used`, from: freeAt };
    const login = sessionProblem(places.sessionsPath, site, now);
    return login === null ? null : { why: `${login} Sign in with \`otium login ${site}\`.`, from: null };
  };
  return new Map(portals.flatMap((site) => {
    const p = problem(site);
    return p ? [[site, p] as const] : [];
  }));
}

/** The portals to read now, those asked for first and then the longest unread; without `byItself` only those asked for. */
export function portalsDue(db: DatabaseSync, places: PortalPlaces, now: Date, byItself: boolean): Site[] {
  const asked = askedFor(db);
  if (!byItself && !SITES.some((site) => asked.has(site))) return [];
  const settings = Settings.open(places.dataDir);
  try {
    if (partOff(settings, "search")) return [];
    const search = searchOf(settings, places.dataDir, "all");
    const due = portalSites(search).flatMap((site) => {
      if (!isRead(db, site)) return [];
      const since = asked.has(site) ? "" : byItself ? dueAt(db, site, site, search.reading) : null;
      return since === null || since > now.toISOString() ? [] : [{ site, since }];
    });
    if (due.length === 0) return [];
    const not = unreadable(places, settings, due.map((d) => d.site), now);
    return due.filter((d) => !not.has(d.site)).sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0)).map((d) => d.site);
  } finally {
    settings.close();
  }
}
