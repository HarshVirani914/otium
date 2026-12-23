// What every change to the database is made with: the open transaction, who makes it, why and when.
// Owns that shape only.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import type { Who } from "./events.ts";

/** The browser tab an application was left in when it went to the user. */
export const leftTabShape = z.strictObject({ url: z.string(), title: z.string() });
export type LeftTab = z.infer<typeof leftTabShape>;

/** What a change is made with. */
export interface Change {
  db: DatabaseSync;
  who: Who;
  reason: string;
  at: string;
  /** The page the agent's browser shows now, where the service has the browser; parking a job from applying records it as the tab left for the user. */
  tab?: (() => LeftTab | null) | undefined;
}

/** A tab left for the user, with the job it belongs to. */
export interface HeldTab extends LeftTab {
  job: string;
}
