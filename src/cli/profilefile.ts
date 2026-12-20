// The user's profile for the setup steps and the checks: read from and saved to otium.db, like
// every other reader, and filled once from profile/profile.json. Owns the dotted-path access the
// steps use ("about.name", "forms.street"); the shape is profile/profile.ts's.

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { keepStoryCards } from "../core/cards.ts";
import { openCoreDatabase, transaction } from "../core/db.ts";
import { PROFILE_FILE } from "../profile/commands.ts";
import { profileShape, type Profile } from "../profile/profile.ts";
import { keptProfile, saveProfile } from "../profile/store.ts";

export const EXAMPLE_NAME = "Alex Muster";
export const EXAMPLE_ACCOUNT = "jobs@example.com";

type Bag = Record<string, unknown>;

export class ProfileDraft {
  readonly profile: Profile;
  readonly #dataDir: string;
  readonly #version: number;

  private constructor(dataDir: string, profile: Profile, version: number) {
    this.#dataDir = dataDir;
    this.profile = profile;
    this.#version = version;
  }

  /** The kept profile of the data directory, or null when there is no otium.db or no profile in it. */
  static read(dataDir: string): ProfileDraft | null {
    if (!existsSync(join(dataDir, "otium.db"))) return null;
    const db = openCoreDatabase(dataDir);
    try {
      const kept = keptProfile(db);
      return kept ? new ProfileDraft(dataDir, kept.profile, kept.version) : null;
    } finally {
      db.close();
    }
  }

  /** The kept profile, or an empty one to start from. */
  static start(dataDir: string): ProfileDraft {
    return ProfileDraft.read(dataDir) ?? new ProfileDraft(dataDir, profileShape.parse({}), 0);
  }

  /** Keeps profile/profile.json of the data directory as the next profile; false when there is no such file, when a profile is kept and `replace` is not set, or when the file is not newer than the kept profile. */
  static importFile(dataDir: string, replace = false): boolean {
    const file = join(dataDir, PROFILE_FILE);
    if (!existsSync(file)) return false;
    const db = openCoreDatabase(dataDir);
    try {
      const kept = keptProfile(db);
      if (kept && !replace) return false;
      // With a profile kept, only a file written since then is the user's newer word; an older copy is the one setup started from.
      if (kept && statSync(file).mtimeMs <= Date.parse(kept.at)) return false;
      const profile = profileShape.parse(JSON.parse(readFileSync(file, "utf8")));
      if (kept && JSON.stringify(kept.profile) === JSON.stringify(profile)) return false;
      transaction(db, () => {
        const at = new Date().toISOString();
        saveProfile({ db, who: "cli", reason: "kept by setup", at }, profile, kept?.version ?? 0);
        keepStoryCards(db, dataDir, "cli", at);
      });
      return true;
    } finally {
      db.close();
    }
  }

  /** The text at a dotted path such as "about.name", or "" when there is none. */
  str(path: string): string {
    let node: unknown = this.profile;
    for (const key of path.split(".")) node = typeof node === "object" && node !== null ? (node as Bag)[key] : undefined;
    return typeof node === "string" ? node : "";
  }

  /** Sets the text at a dotted path; the path must name a text field of the profile. */
  set(path: string, value: string): void {
    const keys = path.split(".");
    const last = keys.pop()!;
    let node: unknown = this.profile;
    for (const key of keys) node = (node as Bag)[key];
    if (typeof node !== "object" || node === null || typeof (node as Bag)[last] !== "string") throw new Error(`${path} is not a text field of the profile.`);
    (node as Bag)[last] = value;
  }

  /** The names of the form details the profile leaves empty. */
  emptyForms(): string[] {
    const { salaryByRole, ...plain } = this.profile.forms;
    return [...Object.entries(plain).filter(([, v]) => v === "").map(([k]) => k), ...(Object.values(salaryByRole).some(Boolean) ? [] : ["salary"])];
  }

  /** Keeps what the steps changed as the next version. */
  save(): void {
    const db = openCoreDatabase(this.#dataDir);
    try {
      transaction(db, () => saveProfile({ db, who: "cli", reason: "set up with otium init", at: new Date().toISOString() }, this.profile, this.#version));
    } finally {
      db.close();
    }
  }
}
