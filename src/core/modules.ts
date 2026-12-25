// What each module (Search, Tailor, Apply) still lacks before it can be used alone. Owns which check
// belongs to which module; the checks themselves are preflight's and health's. It runs no slow
// check: a dependency outside Otium is reported as it was last seen.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { applyNeeds } from "../applying/needs.ts";
import { approvedBases } from "../basecv/store.ts";
import { keptProfile } from "../profile/store.ts";
import { offWords, partOff, PARTS, type Part } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";
import { latestHealth, type Health } from "./preflight/health.ts";
import { setupProblems, type PreflightPlaces } from "./preflight/preflight.ts";

export const moduleShape = z.strictObject({
  module: z.enum(PARTS),
  ready: z.boolean(),
  /** What is missing and what the user does about it; empty when the module is ready. */
  lacks: z.array(z.strictObject({ what: z.string(), fix: z.string() })),
});
export type ModuleState = z.infer<typeof moduleShape>;

/** The health checks each module needs, by name. Search needs none: a portal that is signed out is only left out. */
const HEALTH: Record<Part, string[]> = {
  search: [],
  tailor: ["writer model", "judge model", "cv browser"],
  apply: ["proxy chrome", "mailbox", "agent model"],
};

function switchedOff(dataDir: string): Set<Part> {
  const settings = Settings.open(dataDir);
  try {
    return new Set(PARTS.filter((part) => partOff(settings, part)));
  } finally {
    settings.close();
  }
}

/** Every module with what it lacks now, by the health results given, or as last seen. */
export function moduleStates(db: DatabaseSync, places: PreflightPlaces, health: Health[] = latestHealth(db)): ModuleState[] {
  const profile = keptProfile(db)?.profile;
  const off = switchedOff(places.dataDir);
  return PARTS.map((module) => {
    const lacks: ModuleState["lacks"] = [];
    // Applying asks this itself, since it refuses for it too.
    if (module !== "apply" && off.has(module)) lacks.push(offWords(module));
    if (module === "apply") lacks.push(...applyNeeds(db, places.dataDir));
    else if (!profile) lacks.push({ what: "No profile is kept yet.", fix: "Fill it in on the Profile page." });
    else if (module === "search" && !profile.searches.some((s) => s.enabled)) lacks.push({ what: "No saved search is switched on.", fix: "Add or switch one on under Jobs, Saved searches." });
    if (module === "tailor" && approvedBases(db).length === 0) lacks.push({ what: "No base CV is approved.", fix: "Draft and approve one on the CVs page." });
    if (module === "apply") lacks.push(...setupProblems(places));
    for (const h of health) if (HEALTH[module].includes(h.name) && h.level === "fail") lacks.push({ what: `${h.name}: ${h.detail}`, fix: h.fix ?? "" });
    return { module, ready: lacks.length === 0, lacks };
  });
}
