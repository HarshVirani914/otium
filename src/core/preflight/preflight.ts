// Preflight: the checks of the user's own setup that an application needs. Owns the list of checks
// and running them into one checklist; each check is a file of its own, and what is outside Otium is
// checked by health.ts.

import { errorMessage } from "../../util/error.ts";
import { checkContext } from "../causes.ts";
import type { Check } from "./check.ts";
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

/** What is wrong with the user's setup, by the check that found it, and what to do about each; a check that fails is reported, never thrown. */
export function setupProblems(places: PreflightPlaces): { check: string; what: string; fix: string }[] {
  const context = checkContext(places);
  return [...CHECKS, ...oldDocuments(places.dataDir)].flatMap((check) => {
    try {
      check.run(context);
      return [];
    } catch (error) {
      return [{ check: check.name, what: `${check.name}: ${errorMessage(error)}`, fix: check.fix }];
    }
  });
}
