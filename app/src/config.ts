// What `otium app install` wrote into the app when it built it: which copy of Otium this app belongs
// to and where the programs its launcher needs are, as an app gets no PATH from the user's shell.

import { readFileSync } from "node:fs";

export interface AppConfig {
  /** The folder of Otium's checkout. */
  root: string;
  /** The dashboard's address, with a slash at the end. */
  dashboard: string;
  path: string;
  /** Tells one build from another, so that an update rebuilds only what changed. */
  build: string;
}

export const readConfig = (file: string): AppConfig => JSON.parse(readFileSync(file, "utf8")) as AppConfig;
