// Shows a job's page in the agent's own browser window, where its logins and half-filled form are:
// the tab left for the user when there is one, else the job's posting in a new tab. It talks to
// Playwright MCP in a session of its own, so it works with no agent running, and never opens an
// address on this machine, which would put the dashboard in the agent's browser (src/boards/guard.ts).

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { isLoopback } from "../boards/guard.ts";
import { BrowserUnreachable, PlaywrightTabs } from "../review/tabs.ts";
import { attemptOf } from "./attempts.ts";
import { samePage } from "./left-tabs.ts";
import { ledgerJob } from "./ledger.ts";
import { Refusal } from "./refusal.ts";
import { routeOf } from "./routes.ts";

export const shownShape = z.strictObject({
  job_id: z.string(),
  /** `tab`: the job's tab was brought to the front. `posting`: it was not open, so its posting was opened in a new tab. */
  shown: z.enum(["tab", "posting"]),
  url: z.string(),
});

export interface Showing {
  jobId: string;
  /** The tab recorded for the job, or null. */
  left: string | null;
  posting: string;
  upstream: string;
}

/** What showing a job needs; refused for an unknown job or when no browser is set up. */
export function showingOf(db: DatabaseSync, jobId: string, upstream: string | undefined): Showing {
  const job = ledgerJob(db, jobId);
  if (!upstream) throw new Refusal("The agent's browser is not set up here (AUTOPILOT_BROWSER_UPSTREAM), so there is no window to show the page in.");
  return { jobId, left: attemptOf(db, jobId).leftTab?.url ?? null, posting: routeOf(db, jobId)?.url ?? job.url, upstream };
}

/** Selects the job's tab in the agent's browser, or opens its posting in a new one; refused when the browser does not answer or the posting is no web page. */
export async function showTab(s: Showing): Promise<z.infer<typeof shownShape>> {
  const tabs = new PlaywrightTabs(s.upstream);
  try {
    const open = s.left === null ? undefined : (await tabs.list()).find((t) => samePage(t.url, s.left as string));
    if (open) {
      await tabs.select(open.index);
      return { job_id: s.jobId, shown: "tab", url: open.url };
    }
    if (!/^https?:\/\//i.test(s.posting)) throw new Refusal(`Job ${s.jobId} has no web address to open in the agent's browser.`);
    if (isLoopback(new URL(s.posting).hostname)) throw new Refusal(`Job ${s.jobId}'s address is on this machine, where the dashboard is: it is never opened in the agent's browser.`);
    await tabs.open(s.posting);
    return { job_id: s.jobId, shown: "posting", url: s.posting };
  } catch (error) {
    if (error instanceof BrowserUnreachable) throw new Refusal(`The agent's browser did not answer: ${error.message} Is the stack up?`);
    throw error;
  } finally {
    await tabs.close();
  }
}
