// The browser tabs left open for the user: the page an application stood on when its job went to
// the user from applying. Owns recording one and listing the ones still held; the browser proxy
// protects them and show_tab brings one forward. A tab is held exactly while its job needs the
// user at applying or at its route page, so nothing has to free it: the job leaving that state does.

import type { DatabaseSync } from "node:sqlite";

import { isLoopback } from "../boards/guard.ts";
import { attemptOf, keepAttempt } from "./attempts.ts";
import type { HeldTab, LeftTab } from "./change.ts";
import { samePage } from "../boards/tabs.ts";

/** The stages whose parked jobs keep their tab: the application itself, and the route page a form could not be recorded on. */
export const LEFT_TAB_STAGES: readonly string[] = ["applying", "checked_open"];

/** Whether `url` is a page worth keeping a tab for: a web address that is not on this machine, where the dashboard is. */
const kept = (url: string): boolean => /^https?:\/\//i.test(url) && URL.canParse(url) && !isLoopback(new URL(url).hostname);

/** Records the tab left for the user for a job just parked from applying; none when no page is known. */
export function recordLeftTab(db: DatabaseSync, jobId: string, tab: LeftTab | null): void {
  keepAttempt(db, jobId, { ...attemptOf(db, jobId), leftTab: tab && kept(tab.url) ? tab : null });
}

/** The tabs held now: those of the jobs that wait for the user at applying. */
export function heldTabs(db: DatabaseSync): HeldTab[] {
  const rows = db.prepare(`SELECT number FROM core_jobs WHERE state = 'needs_you' AND stopped_at IN (${LEFT_TAB_STAGES.map(() => "?").join(", ")})`).all(...LEFT_TAB_STAGES) as { number: number }[];
  return rows.flatMap((r) => {
    const job = `job-${r.number}`;
    const tab = attemptOf(db, job).leftTab;
    return tab ? [{ job, ...tab }] : [];
  });
}

/**
 * The tab to show for a recorded one among `tabs`: the one with its address and title, else its
 * address, else the same path on the same site (a page that moved on one step); null when none.
 */
export function findTab<T extends { url: string; title: string }>(tabs: T[], left: LeftTab): T | null {
  const path = (u: string): string => (URL.canParse(u) ? new URL(u).origin + new URL(u).pathname : u);
  return (
    tabs.find((t) => samePage(t.url, left.url) && t.title === left.title) ??
    tabs.find((t) => samePage(t.url, left.url)) ??
    tabs.find((t) => path(t.url) === path(left.url) && t.title === left.title) ??
    tabs.find((t) => path(t.url) === path(left.url)) ??
    null
  );
}
