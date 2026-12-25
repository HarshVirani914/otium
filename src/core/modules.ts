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
import { SETUP_STEPS, type Lack, type SetupStep } from "./setup-steps.ts";

export const lackShape = z.strictObject({ what: z.string(), fix: z.string(), step: z.enum(SETUP_STEPS).nullable().describe("The step of the guided setup it is done in; null when none covers it.") });

export const moduleShape = z.strictObject({
  module: z.enum(PARTS),
  ready: z.boolean(),
  /** What is missing and what the user does about it; empty when the module is ready. */
  lacks: z.array(lackShape),
});
export type ModuleState = z.infer<typeof moduleShape>;

/** The health checks each module needs, by name, with the setup step that puts each right. Search needs none: a portal that is signed out is only left out. */
const HEALTH: Record<Part, Record<string, SetupStep | null>> = {
  search: {},
  // The CV browser is a part of Otium the user installs, not one they choose in a step.
  tailor: { "writer model": "writer", "judge model": "writer", "cv browser": null },
  apply: { "proxy chrome": "browser", mailbox: "mail", "agent model": "browser" },
};
/** The setup steps for what applying's own checks find; a check not named here is about files of an earlier version. */
const SETUP: Record<string, SetupStep> = { model: "browser" };

/** The parts a user data directory has switched on. */
export function partsOn(dataDir: string): Part[] {
  const settings = Settings.open(dataDir);
  try {
    return PARTS.filter((part) => !partOff(settings, part));
  } finally {
    settings.close();
  }
}

/** Every module with what it lacks now, by the health results given, or as last seen. */
export function moduleStates(db: DatabaseSync, places: PreflightPlaces, health: Health[] = latestHealth(db)): ModuleState[] {
  const profile = keptProfile(db)?.profile;
  const on = new Set(partsOn(places.dataDir));
  return PARTS.map((module) => {
    const lacks: Lack[] = [];
    // Applying asks this itself, since it refuses for it too.
    if (module !== "apply" && !on.has(module)) lacks.push({ ...offWords(module), step: null });
    if (module === "search" && !profile?.searches.some((s) => s.enabled)) lacks.push({ what: "No saved search is switched on.", fix: "Add or switch one on under Jobs, Saved searches.", step: "look" });
    if (module === "tailor") {
      if (!profile) lacks.push({ what: "No profile is kept yet.", fix: "Fill it in on the Profile page.", step: "cv" });
      else if (profile.experience.length + profile.projects.length + profile.education.length === 0) lacks.push({ what: "Your profile names no work, projects or studies to write from.", fix: "Add them on the Profile page.", step: "cv" });
      if (approvedBases(db).length === 0) lacks.push({ what: "No base CV is approved.", fix: "Draft and approve one on the CVs page.", step: "base" });
    }
    if (module === "apply") lacks.push(...applyNeeds(db, places.dataDir), ...setupProblems(places).map((p) => ({ what: p.what, fix: p.fix, step: SETUP[p.check] ?? null })));
    for (const h of health) if (h.name in HEALTH[module] && h.level === "fail") lacks.push({ what: `${h.name}: ${h.detail}`, fix: h.fix ?? "", step: HEALTH[module][h.name] ?? null });
    return { module, ready: lacks.length === 0, lacks };
  });
}
