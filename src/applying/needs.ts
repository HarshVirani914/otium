// What applying needs before anything can be sent: an agent to fill the forms in, and the user's
// own details and answers to fill them in with. Owns that list; what is outside Otium (the agent's
// model, the browser) is not asked here, since an application waits for it instead of being refused.

import type { DatabaseSync } from "node:sqlite";

import { answersOf } from "../core/answers.ts";
import type { Lack } from "../core/setup-steps.ts";
import { keptProfile } from "../profile/store.ts";
import { partOff } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";

/** What is missing and what the user does about it; empty when an application can be made. */
export function applyNeeds(db: DatabaseSync, dataDir: string): Lack[] {
  const needs: Lack[] = [];
  const settings = Settings.open(dataDir);
  let agent: string;
  try {
    agent = String(settings.get("agent.start") ?? "");
    const off = partOff(settings, "apply");
    if (off) needs.push({ ...off, step: null });
  } finally {
    settings.close();
  }
  if (agent === "" || agent === "none") needs.push({ what: "No agent is chosen to fill in the forms.", fix: "Choose one in Settings (agent.start).", step: "browser" });
  const about = keptProfile(db)?.profile.about;
  if (!about) needs.push({ what: "No profile is kept yet.", fix: "Fill it in on the Profile page.", step: "answers" });
  else {
    const missing = (["name", "email", "phone"] as const).filter((field) => about[field].trim() === "");
    if (missing.length > 0) needs.push({ what: `Your profile lacks what every form asks for: ${missing.join(", ")}.`, fix: "Add it on the Profile page.", step: "answers" });
  }
  if (answersOf(db).length === 0) needs.push({ what: "No answers to the usual screening questions are kept yet.", fix: "Add them under Profile, What forms ask.", step: "answers" });
  return needs;
}
