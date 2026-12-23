// The search a command works from: the settings' limits and weights plus the saved searches of
// the profile that are applied for. Owns that one join; it does not decide what a search finds.

import { loadSearch, type SearchConfig } from "../discovery/search.ts";
import type { Settings } from "../settings/store.ts";
import { applyingFor } from "../profile/facts.ts";
import { readProfile } from "../profile/store.ts";

/** The settings' search with the profile's enabled saved searches, all of them or those applied for; without a profile or an enabled search, one with nothing to find (so a view still shows). */
export function searchOf(settings: Settings, dataDir: string, which: "all" | "applied" = "applied"): SearchConfig {
  try {
    const kept = readProfile(dataDir);
    const profile = which === "all" ? kept : applyingFor(kept);
    if (profile.searches.some((s) => s.enabled)) return loadSearch(settings, profile);
  } catch {
    // No profile yet: the settings alone describe the search.
  }
  return loadSearch(settings);
}
