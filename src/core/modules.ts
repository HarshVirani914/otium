// What each module (Search, Tailor, Apply) still lacks before it can be used alone. Owns which check
// belongs to which module; the checks themselves are preflight's and health's. It runs no slow
// check: a dependency outside Otium is reported as it was last seen.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { applyNeeds } from "../applying/needs.ts";
import { approvedBases } from "../basecv/store.ts";
import { keptProfile } from "../profile/store.ts";
import { latestHealth, type Health } from "./preflight/health.ts";
import { runPreflight, type PreflightPlaces } from "./preflight/preflight.ts";

export const MODULES = ["search", "tailor", "apply"] as const;

export const moduleShape = z.strictObject({
  module: z.enum(MODULES),
  ready: z.boolean(),
  /** What is missing and what the user does about it; empty when the module is ready. */
  lacks: z.array(z.strictObject({ what: z.string(), fix: z.string() })),
});
export type ModuleState = z.infer<typeof moduleShape>;

/** The checks each module needs, by name. Search needs none: a portal that is signed out is only left out. */
const CHECKS: Record<(typeof MODULES)[number], { preflight: string[]; health: string[] }> = {
  search: { preflight: [], health: [] },
  tailor: { preflight: [], health: ["writer model", "judge model", "cv browser"] },
  apply: { preflight: ["tracker", "model", "pipeline token"], health: ["proxy chrome", "mailbox", "agent model"] },
};

/** Every module with what it lacks now, by the health results given, or as last seen. */
export function moduleStates(db: DatabaseSync, places: PreflightPlaces, now: Date, health: Health[] = latestHealth(db)): ModuleState[] {
  const profile = keptProfile(db)?.profile;
  const preflight = runPreflight(places, now).checks;
  return MODULES.map((module) => {
    const lacks: ModuleState["lacks"] = [];
    if (module === "apply") lacks.push(...applyNeeds(db, places.dataDir));
    else if (!profile) lacks.push({ what: "No profile is kept yet.", fix: "Fill it in on the Profile page." });
    else if (module === "search" && !profile.searches.some((s) => s.enabled)) lacks.push({ what: "No saved search is switched on.", fix: "Add or switch one on under Searches on the Profile page." });
    if (module === "tailor" && approvedBases(db).length === 0) lacks.push({ what: "No base CV is approved.", fix: "Draft and approve one on the Profile page, under CVs." });
    for (const c of preflight) if (CHECKS[module].preflight.includes(c.name) && !c.ok) lacks.push({ what: `${c.name}: ${c.detail ?? "missing"}`, fix: c.fix ?? "" });
    for (const h of health) if (CHECKS[module].health.includes(h.name) && h.level === "fail") lacks.push({ what: `${h.name}: ${h.detail}`, fix: h.fix ?? "" });
    return { module, ready: lacks.length === 0, lacks };
  });
}
