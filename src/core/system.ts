// Which application system a job is applied on. Owns that reading of an apply URL; the
// runbooks say which hosts belong to which system.

import { findRunbook } from "../applying/runbook.ts";
import { siteOfUrl } from "../boards/sites.ts";
import { SITES } from "../pacing/config.ts";

/** Sources whose postings are only listed there; where they are applied to is the page the URL names. */
const LISTINGS: readonly string[] = [...SITES, "bundesagentur"];

/**
 * The system a posting is applied on: the one a runbook covers, else the job board whose
 * page it is, else the host of the page, so that unknown company sites are told apart.
 */
export function systemOf(runbooksDir: string, source: string, applyUrl: string): string {
  const runbook = findRunbook(runbooksDir, LISTINGS.includes(source) ? "" : source, applyUrl);
  if (runbook) return runbook.system;
  const site = siteOfUrl(applyUrl);
  if (site) return site;
  return URL.canParse(applyUrl) ? new URL(applyUrl).host : source;
}
