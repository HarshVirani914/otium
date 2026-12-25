// What one preflight check is. Owns the type and the places a check may look; each check is a
// file of its own beside this one, and the list of them is preflight.ts.

import type { DataPaths } from "../../config/data-dir.ts";

export interface CheckContext {
  paths: DataPaths;
  /** The environment, with the stored settings filled in where it says nothing. */
  env: Record<string, string | undefined>;
  /** The agent Otium starts, or "none". */
  agent: string;
}

export interface Check {
  name: string;
  /** What the user does when it fails. */
  fix: string;
  /** Returns when all is well; throws an Error whose message says what is wrong. */
  run(context: CheckContext): void;
}
