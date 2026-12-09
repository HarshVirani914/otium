// The browser tabs left open for the user: the page an application stood on when its job went to
// the user from applying. Owns recording one and listing the ones still held; the browser proxy
// protects them and show_tab brings one forward. A tab is held exactly while its job needs the
// user at applying, so nothing has to free it: the job leaving that state does.

import type { DatabaseSync } from "node:sqlite";

import { attemptOf, keepAttempt, type LeftTab } from "./attempts.ts";

export interface HeldTab extends LeftTab {
  job: string;
}

/** Whether `url` is a page worth keeping a tab for: a web address, not a blank tab. */
const kept = (url: string): boolean => /^https?:\/\//i.test(url);

/** Records the tab left for the user for a job just parked from applying; none when no page is known. */
export function recordLeftTab(db: DatabaseSync, jobId: string, tab: LeftTab | null): void {
  keepAttempt(db, jobId, { ...attemptOf(db, jobId), leftTab: tab && kept(tab.url) ? tab : null });
}

/** The tabs held now: those of the jobs that wait for the user at applying. */
export function heldTabs(db: DatabaseSync): HeldTab[] {
  const rows = db.prepare("SELECT number FROM core_jobs WHERE state = 'needs_you' AND stopped_at = 'applying'").all() as { number: number }[];
  return rows.flatMap((r) => {
    const job = `job-${r.number}`;
    const tab = attemptOf(db, job).leftTab;
    return tab ? [{ job, ...tab }] : [];
  });
}

/** The same page, ignoring the part after #. */
export function samePage(a: string, b: string): boolean {
  const bare = (u: string): string => u.split("#")[0] as string;
  return bare(a) === bare(b);
}
