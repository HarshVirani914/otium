// The commands over the profile: read it, save it, and fill it once from an earlier setup. Owns
// their inputs and who may give them: reading is anyone's, every change is the user's.

import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

import { z } from "zod";

import { errorMessage } from "../util/error.ts";

import { changing, reading, type Command } from "../core/command.ts";
import { keepStoryCards } from "../core/cards.ts";
import { Refusal } from "../core/refusal.ts";
import { profileShape } from "./profile.ts";
import { keptProfile, saveProfile } from "./store.ts";

/** Where a profile file is read from once and written by an export, under the user data directory. */
export const PROFILE_FILE = "profile/profile.json";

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
    title: "Import a profile file",
    description: "Fill an empty profile from profile/profile.json in the user data directory, once. Refused once a profile is saved; the file is not read again.",
    givenBy: "user",
    input: z.strictObject({}),
    output: profileAnswer,
    before: (places) => ({ dataDir: places.dataDir }),
    handle: (change, _input, { dataDir }) => {
      if (keptProfile(change.db)) throw new Refusal("A profile is saved already. Edit it on the Profile page.");
      const file = join(dataDir, PROFILE_FILE);
      if (!existsSync(file)) throw new Refusal(`There is no ${PROFILE_FILE} under ${dataDir} to import.`);
      let profile;
      try {
        profile = profileShape.parse(JSON.parse(readFileSync(file, "utf8")));
      } catch (error) {
        throw new Refusal(`${PROFILE_FILE} is not a profile: ${errorMessage(error)}`);
      }
      const version = saveProfile(change, profile, 0);
      // Until the base CVs replace stories, the CV tools read the cards of the same folder.
      keepStoryCards(change.db, dataDir, change.who, change.at);
      return { version, profile };
    },
  }),
  changing({
    name: "export_profile",
    destructive: false,
    idempotent: true,
    title: "Export the profile",
    description: "Write the newest profile as profile/profile.json under a folder, by default the user data directory. A file that is replaced is kept beside it.",
    givenBy: "user",
    input: z.strictObject({ folder: z.string().trim().min(1).max(1000).optional().describe("An absolute path; without one, the user data directory.") }),
    output: z.strictObject({ file: z.string(), backup: z.string().nullable() }),
    before: (places) => ({ dataDir: places.dataDir }),
    handle: (change, input, { dataDir }) => {
      const kept = keptProfile(change.db);
      if (!kept) throw new Refusal("No profile is kept yet.");
      if (input.folder !== undefined && !isAbsolute(input.folder)) throw new Refusal(`Give the folder as an absolute path, not ${input.folder}.`);
      const file = join(input.folder ?? dataDir, PROFILE_FILE);
      // The file holds personal details: a folder made here is the owner's only, and a link is never written through.
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      // lstat looks at the path itself: a link that points nowhere yet, or a linked folder, passes existsSync.
      for (const path of [dirname(file), file]) {
        if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Refusal(`${path} is a link; remove it or give another folder.`);
      }
      const backup = lstatSync(file, { throwIfNoEntry: false }) ? `${file}.before-${change.at.replace(/[-:.]/g, "").slice(0, 15)}` : null;
      if (backup) {
        rmSync(backup, { force: true });
        copyFileSync(file, backup, constants.COPYFILE_EXCL);
      }
      // A file made here and moved over the target, so nothing already in the way is ever opened.
      const next = `${file}.${process.pid}.next`;
      rmSync(next, { force: true });
      writeFileSync(next, `${JSON.stringify(kept.profile, null, 2)}\n`, { mode: 0o600, flag: "wx" });
      renameSync(next, file);
      return { file, backup };
    },
  }),
];
