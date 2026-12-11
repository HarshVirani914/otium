// The commands over the profile: read it, save it, and fill it once from an earlier setup. Owns
// their inputs and who may give them: reading is anyone's, every change is the user's.

import { z } from "zod";

import { changing, reading, type Command } from "../core/command.ts";
import { listStories, storyOf } from "../core/evidence.ts";
import { factOf, PROFILE } from "../core/facts.ts";
import { Refusal } from "../core/refusal.ts";
import { importOld } from "./import-old.ts";
import { profileShape } from "./profile.ts";
import { keptProfile, saveProfile } from "./store.ts";

const profileAnswer = z.strictObject({ version: z.number().int(), profile: profileShape });

export const PROFILE_COMMANDS: readonly Command[] = [
  reading({
    name: "get_profile",
    title: "Profile",
    description: "Everything Otium knows about the user: experience, projects, education, research, skills and availability. Version 0 means nothing is saved yet. Only the user changes it.",
    givenBy: "both",
    input: z.strictObject({}),
    output: profileAnswer,
    handle: (db) => {
      const kept = keptProfile(db);
      return { version: kept?.version ?? 0, profile: kept?.profile ?? profileShape.parse({}) };
    },
  }),
  changing({
    name: "save_profile",
    destructive: false,
    idempotent: true,
    title: "Save the profile",
    description: "Save the whole profile as its next version.",
    givenBy: "user",
    input: z.strictObject({ profile: profileShape, based_on: z.number().int().min(0).describe("The version the profile was edited from; 0 for the first.") }),
    output: profileAnswer,
    handle: (change, input) => ({ version: saveProfile(change, input.profile, input.based_on), profile: input.profile }),
  }),
  changing({
    name: "import_profile",
    destructive: false,
    idempotent: false,
    title: "Import the earlier profile",
    description: "Fill an empty profile from the profile and stories an earlier version of Otium kept. Refused once a profile is saved.",
    givenBy: "user",
    input: z.strictObject({}),
    output: profileAnswer,
    handle: (change) => {
      if (keptProfile(change.db)) throw new Refusal("A profile is saved already. Edit it on the Profile page.");
      const profile = importOld(factOf(change.db, PROFILE).content, listStories(change.db).map((s) => storyOf(change.db, s.id).story));
      return { version: saveProfile(change, profile, 0), profile };
    },
  }),
];
