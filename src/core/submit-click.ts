// The Submit click as the browser proxy sees it: after ready_to_submit cleared a job, the proxy
// asks here before it passes an agent's call on. The click on the cleared control is recorded as
// sent before it reaches the browser, every other action is refused until then, and a second
// click on the same control after it. Owns that record; clearing a job is the apply stage's.

import type { DatabaseSync } from "node:sqlite";

import { attemptOf, keepAttempt } from "./attempts.ts";
import { appendEvent } from "./events.ts";

/** The agent tools that act on the page; after a clearance, the only one let through is the click on Submit. */
const ACTING = new Set(["browser_click", "browser_type", "browser_press_key", "browser_fill_form", "browser_select_option", "browser_drag", "browser_hover", "browser_evaluate", "browser_file_upload", "browser_handle_dialog", "browser_navigate", "browser_navigate_back", "browser_tabs"]);

/**
 * What the browser proxy asks before it passes an agent's call on: the job being applied to
 * now, if cleared and not clicked yet, takes the click on its Submit control and nothing else;
 * that click is recorded as sent before it reaches the browser. After it, a second click on the
 * same control on the same page is refused. Returns the refusal, or null to pass the call on.
 */
export function submitClick(db: DatabaseSync, name: string, args: Record<string, unknown>, page: string | null, at: string): string | null {
  const held = db.prepare("SELECT number, job FROM core_tasks WHERE kind = 'apply' AND state = 'held' ORDER BY number DESC LIMIT 1").get() as { number: number; job: number } | undefined;
  if (!held) return null;
  const jobId = `job-${held.job}`;
  const attempt = attemptOf(db, jobId);
  if (attempt.task !== `task-${held.number}` || attempt.clearedAt === null || attempt.submitRef === null) return null;
  // Playwright MCP names the element clicked by `target`; older versions said `ref`.
  const onSubmit = name === "browser_click" && (args["target"] ?? args["ref"]) === attempt.submitRef;
  if (attempt.submitClickedAt !== null) {
    return onSubmit && page === attempt.submitPage ? `Refused by the autopilot: Submit was already clicked for ${jobId} at ${attempt.submitClickedAt}; never click it again. Call record_submission on the page it led to.` : null;
  }
  if (onSubmit) {
    keepAttempt(db, jobId, { ...attempt, submitClickedAt: at, submitPage: page });
    appendEvent(db, { subject: { kind: "job", id: jobId }, kind: "submit_clicked", who: "pipeline", reason: `the click on Submit (${attempt.submitRef}) was sent to the browser`, change: { from: attempt.clearedAt, to: at }, at });
    return null;
  }
  if (!ACTING.has(name)) return null;
  return `Refused by the autopilot: ${jobId} is cleared to submit, so the only action now is browser_click on the Submit control ${attempt.submitRef}. If the page changed, take a snapshot and call ready_to_submit again with the Submit control's new ref.`;
}
