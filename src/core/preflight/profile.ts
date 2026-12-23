// Preflight check: the profile holds the logistics and skills that scoring and forms read.
// Owns nothing but the check.

import { applyingFor, logisticsOf, skillsOf } from "../../profile/facts.ts";
import { readProfile } from "../../profile/store.ts";
import type { Check } from "./check.ts";

export const profile: Check = {
  name: "profile",
  required: true,
  fix: "Open the Profile page and fill in your availability (places, notice days, start rule, remote preference) your skills, and a saved search that Otium applies for.",
  run({ paths }) {
    const kept = readProfile(paths.dataDir);
    logisticsOf(kept);
    skillsOf(kept);
    if (!applyingFor(kept).searches.some((s) => s.enabled)) throw new Error("No saved search that is switched on is applied for: each only shows jobs, or is off.");
  },
};
