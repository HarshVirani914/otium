// Shows a job's page in the agent's own browser window, where its logins and half-filled form are:
// the tab left for the user when there is one, else the job's posting in a new tab. It talks to
// Playwright MCP in a session of its own, so it works with no agent running, and never opens an
// address on this machine, which would put the dashboard in the agent's browser (src/boards/guard.ts).

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { isLoopback } from "../boards/guard.ts";
import { BrowserUnreachable, PlaywrightTabs } from "../boards/tabs.ts";
import { attemptOf } from "./attempts.ts";
import type { LeftTab } from "./change.ts";
import { findTab } from "./left-tabs.ts";
import { samePage } from "../boards/tabs.ts";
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
  left: LeftTab | null;
  posting: string;
  upstream: string;
  /** Why the posting may not be opened (its board is stopped), or null. */
  stopped: string | null;
}

/** Where the stack's browser is when the environment does not say, as `otium start` sets it up. */
export const DEFAULT_BROWSER_UPSTREAM = "http://127.0.0.1:8931";

/** What showing a job needs; refused for an unknown job. */
export function showingOf(db: DatabaseSync, jobId: string, upstream: string | undefined, stopped: (posting: string) => string | null): Showing {
  const job = ledgerJob(db, jobId);
  const posting = routeOf(db, jobId)?.url ?? job.url;
  return { jobId, left: attemptOf(db, jobId).leftTab, posting, upstream: upstream || DEFAULT_BROWSER_UPSTREAM, stopped: stopped(posting) };
}

/** Selects the job's tab in the agent's browser, or opens its posting in a new one; refused when the browser does not answer, the posting is no web page or its board is stopped. */
export async function showTab(s: Showing): Promise<z.infer<typeof shownShape>> {
  const tabs = new PlaywrightTabs(s.upstream);
  try {
    const listed = await tabs.list();
    const open = s.left ? findTab(listed, s.left) : null;
    if (open) {
      await tabs.select(open.index);
      return { job_id: s.jobId, shown: "tab", url: open.url };
    }
    if (!/^https?:\/\//i.test(s.posting)) throw new Refusal(`Job ${s.jobId} has no web address to open in the agent's browser.`);
    if (isLoopback(new URL(s.posting).hostname)) throw new Refusal(`Job ${s.jobId}'s address is on this machine, where the dashboard is: it is never opened in the agent's browser.`);
    // A tab already on the posting is shown, not doubled by every click.
    const already = listed.find((t) => samePage(t.url, s.posting));
    if (already) {
      await tabs.select(already.index);
      return { job_id: s.jobId, shown: "posting", url: already.url };
    }
    if (s.stopped) throw new Refusal(s.stopped);
    await tabs.open(s.posting);
    // A redirect may have led to this machine; that tab is closed rather than left in the agent's browser.
    const now = (await tabs.list()).find((t) => t.current);
    if (now && URL.canParse(now.url) && isLoopback(new URL(now.url).hostname)) {
      await tabs.closeTab(now.index);
      throw new Refusal(`Job ${s.jobId}'s address led to this machine, where the dashboard is: its tab was closed.`);
    }
    return { job_id: s.jobId, shown: "posting", url: s.posting };
  } catch (error) {
    if (error instanceof BrowserUnreachable) throw new Refusal(`The agent's browser did not answer: ${error.message} Is the stack up?`);
    throw error;
  } finally {
    await tabs.close();
  }
}
