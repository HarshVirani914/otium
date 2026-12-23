// The portals an agent reads and what a reading costs. Owns that a portal is read only when it is
// switched on and a saved search asks for something; the queries themselves are the saved searches'.

import type { SearchConfig } from "../discovery/search.ts";
import type { PipelineConfig, Site } from "../pacing/config.ts";

/** The portals to read, in the order they were switched on. */
export const portalSites = (search: SearchConfig): Site[] => (search.queries.length > 0 ? search.portals : []);

/** What the sources are asked, and how many of each portal's daily searches one reading of them all takes. */
export function askedOf(search: SearchConfig, pacing: PipelineConfig) {
  return {
    queries: search.queries.map(({ query, location, searches }) => ({ query, location, searches })),
    portals: portalSites(search).map((site) => ({ site, searches: search.queries.length, cap: pacing.caps[site].search })),
  };
}
