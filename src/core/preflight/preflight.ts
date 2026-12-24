// Preflight: the checks of the user's own setup that an application needs. Owns the list of checks
// and running them into one checklist; each check is a file of its own, and what is outside Otium is
// checked by health.ts.

import { userPaths } from "../../config/data-dir.ts";
import { Settings } from "../../settings/store.ts";
import { environmentOf } from "../../settings/environment.ts";
import { errorMessage } from "../../util/error.ts";
import type { Check, CheckContext } from "./check.ts";
import { model } from "./model.ts";
import { oldDocuments } from "./old-documents.ts";
import { pipelineToken } from "./pipeline-token.ts";
import { tracker } from "./tracker.ts";

const CHECKS: readonly Check[] = [tracker, model, pipelineToken];

export interface PreflightPlaces {
  dataDir: string;
  env: Record<string, string | undefined>;
  sessionsPath: string;
}

/** What is wrong with the user's setup and what to do about each; a check that fails is reported, never thrown. */
export function setupProblems(places: PreflightPlaces): { what: string; fix: string }[] {
  const settings = Settings.open(places.dataDir);
  try {
    const env = environmentOf(places, settings);
    const context: CheckContext = { paths: userPaths(places.dataDir, env), env };
    return [...CHECKS, ...oldDocuments(places.dataDir)].flatMap((check) => {
      try {
        check.run(context);
        return [];
      } catch (error) {
        return [{ what: `${check.name}: ${errorMessage(error)}`, fix: check.fix }];
      }
    });
  } finally {
    settings.close();
  }
}
