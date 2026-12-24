// Preflight check: no tracker.yml of an earlier version is left unread, so that Otium does not
// apply again to what it lists. Owns nothing but the check.

import { readTrackerYml } from "../tracker-move.ts";
import type { Check } from "./check.ts";

export const tracker: Check = {
  name: "tracker",
  fix: "Repair the tracker.yml the message names, or move it aside.",
  run: ({ paths }) => void readTrackerYml(paths.dataDir),
};
