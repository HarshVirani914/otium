// What the sources are asked for: every query of the enabled saved searches, once per place. Owns
// that list and where a query looks; the title words, exclusions and places of a search then
// filter what comes back. It asks nothing itself.

import { localNameOf, namesOf } from "../jobs/countries.ts";
import type { SavedSearch } from "../profile/profile.ts";

/** The days a posting counts as fresh for a search that does not say. */
export const DEFAULT_FRESHNESS_DAYS = 30;

/** More places than this are cheaper asked as one country, and filtered here. */
const MOST_PLACES = 3;

export interface Query {
  query: string;
  /** A place, a country by its own name, or empty for anywhere. */
  location: string;
  /** Whether `location` is a whole country. */
  countryWide: boolean;
  country: string;
  /** Empty asks for any kind of job, or any level. */
  jobTypes: SavedSearch["jobTypes"];
  levels: SavedSearch["levels"];
  postedWithinDays: number;
  /** The names of the searches that ask it. */
  searches: string[];
}

function placesOf(s: SavedSearch): { location: string; countryWide: boolean }[] {
  const country = namesOf(s.country).map((n) => n.toLowerCase());
  const towns = s.places.filter((p) => !country.includes(p.toLowerCase()));
  if (s.country.trim() === "") return (towns.length > 0 ? towns : [""]).map((location) => ({ location, countryWide: false }));
  const wide = towns.length === 0 || towns.length < s.places.length || s.remote || towns.length > MOST_PLACES;
  return wide ? [{ location: localNameOf(s.country), countryWide: true }] : towns.map((location) => ({ location, countryWide: false }));
}

/** Both lists together; empty when either is, since that one takes any. */
const widest = <T>(a: T[], b: T[]): T[] => (a.length === 0 || b.length === 0 ? [] : [...new Set([...a, ...b])]);

/** The queries of the given searches in their order. One that several searches ask in the same place is one query, wide enough for all of them. */
export function queriesOf(searches: SavedSearch[]): Query[] {
  const found = new Map<string, Query>();
  for (const s of searches) {
    for (const { location, countryWide } of placesOf(s)) {
      for (const query of s.queries) {
        const key = `${query}\n${location}`.toLowerCase();
        const same = found.get(key);
        const days = s.postedWithinDays ?? DEFAULT_FRESHNESS_DAYS;
        if (!same) found.set(key, { query, location, countryWide, country: s.country, jobTypes: s.jobTypes, levels: s.levels, postedWithinDays: days, searches: [s.name] });
        else
          found.set(key, {
            ...same,
            jobTypes: widest(same.jobTypes, s.jobTypes),
            levels: widest(same.levels, s.levels),
            postedWithinDays: Math.max(same.postedWithinDays, days),
            searches: same.searches.includes(s.name) ? same.searches : [...same.searches, s.name],
          });
      }
    }
  }
  return [...found.values()];
}
