// Preflight check: the profile holds the logistics and skills that scoring and forms read.
// Owns nothing but the check.

import { existsSync } from "node:fs";

import { loadLogistics } from "../../discovery/logistics.ts";
import { loadSkills } from "../../discovery/scoring.ts";
import type { Check } from "./check.ts";

export const profile: Check = {
  name: "profile",
  required: true,
  fix: "Open the Profile page and start from the profile in your data folder (`otium init cv` interviews you to write it), then change it there.",
  run({ paths }) {
    if (!existsSync(paths.profilePath)) throw new Error("No profile is kept yet, and none is read from your data folder while a run works.");
    loadLogistics(paths.profilePath);
    loadSkills(paths.profilePath);
  },
};
