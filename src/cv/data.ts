// What the CV commands know about the user: the profile and the approved base CVs, read from
// otium.db. One CvData is made per command and reads them once. It never writes, and reads no
// other file of the user data directory.

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { approvedBases } from "../basecv/store.ts";
import type { Profile } from "../profile/profile.ts";
import { keptProfile } from "../profile/store.ts";
import { baseText } from "../tailoring/from-base.ts";

export class CvData {
  readonly dataDir: string;
  #read: { profile: Profile; bases: string[]; skills: string[] } | null = null;

  constructor(dataDir: string) {
    this.dataDir = resolve(dataDir);
  }

  #kept(): NonNullable<CvData["read"]> {
    return (this.#read ??= this.read);
  }

  /** The kept profile and approved bases; throws before a profile is kept. */
  private get read(): { profile: Profile; bases: string[]; skills: string[] } {
    const file = join(this.dataDir, "otium.db");
    const db = existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null;
    try {
      db?.exec("PRAGMA busy_timeout = 10000;");
      const kept = db ? keptProfile(db) : null;
      if (!db || !kept) throw new Error("No profile is kept yet. Fill it in on the Profile page.");
      const bases = approvedBases(db);
      return { profile: kept.profile, bases: bases.map(baseText), skills: bases.flatMap((b) => b.content.skills) };
    } finally {
      db?.close();
    }
  }

  profile(): Profile {
    return this.#kept().profile;
  }

  /** Every skill the profile and the approved bases name. */
  skills(): string[] {
    const p = this.profile();
    return [...new Set([...p.skills, ...[...p.experience, ...p.projects].flatMap((e) => e.skills), ...this.#kept().skills])];
  }

  /** All the user's own text, for "does the user have this" checks. */
  factText(): string {
    const p = this.profile();
    const own = [...p.experience, ...p.projects].flatMap((e) => Object.values(e).flat().map(String));
    return [...own, ...p.research.flatMap((r) => Object.values(r).map(String)), ...this.skills(), ...this.#kept().bases].join("\n");
  }
}
