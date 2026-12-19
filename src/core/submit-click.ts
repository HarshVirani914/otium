// The Submit click as the browser proxy sees it: after ready_to_submit cleared a job, the proxy
// asks here before it passes an agent's call on. The click on the cleared control is recorded as
// sent before it reaches the browser, every other action is refused until then, and a second
// click on the same control after it. Before a clearance, a click on a control whose label says it
// sends the application is refused, so the click cannot happen unrecorded. Owns that record;
// clearing a job is the apply stage's.

import type { DatabaseSync } from "node:sqlite";

import { attemptOf, keepAttempt } from "./attempts.ts";
import { appendEvent } from "./events.ts";

/** The agent tools that act on the page; after a clearance, the only one let through is the click on Submit. */
const ACTING = new Set(["browser_click", "browser_type", "browser_press_key", "browser_fill_form", "browser_select_option", "browser_drag", "browser_hover", "browser_evaluate", "browser_file_upload", "browser_handle_dialog", "browser_navigate", "browser_navigate_back", "browser_tabs"]);

/** What the proxy read of the page a call acts on (structurally the proxy's GatePage). */
export interface SubmitPage {
  url: string | null;
  /** The targeted element's name and text; null when the call names no element. */
  label: string | null;
  /** Whether the page asks for a password, so its own "Submit" signs in and sends no application. */
  signIn: boolean;
}

// Labels that send an application. "Apply" and "Bewerben" are left out: they usually open the form.
const SENDS = /^(submit|send|senden|absenden|abschicken|einreichen|versenden)\b|\b(submit|send)\s+(my\s+|your\s+|the\s+)?application\b|\bbewerbung\s+(jetzt\s+)?(senden|absenden|abschicken|versenden|einreichen)\b|\b(absenden|abschicken)\b/i;
// A "Send" that asks for a code or a message, not the application.
const NOT_APPLICATION = /\b(code|link|otp|verification|verify|bestätigung|bestätigen|message|nachricht|e-?mail)\b/i;

/** Whether a control with this label most likely sends the application. */
export function sendsApplication(label: string): boolean {
  const text = label.replace(/\s+/g, " ").trim();
  return SENDS.test(text) && !NOT_APPLICATION.test(text);
}

/**
 * What the browser proxy asks before it passes an agent's call on: the job being applied to
 * now, if cleared and not clicked yet, takes the click on its Submit control and nothing else;
 * that click is recorded as sent before it reaches the browser. After it, a second click on the
 * same control on the same page is refused. Returns the refusal, or null to pass the call on.
 */
export function submitClick(db: DatabaseSync, name: string, args: Record<string, unknown>, page: SubmitPage, at: string): string | null {
  const held = db.prepare("SELECT number, job FROM core_tasks WHERE kind = 'apply' AND state = 'held' ORDER BY number DESC LIMIT 1").get() as { number: number; job: number } | undefined;
  if (!held) return null;
  const jobId = `job-${held.job}`;
  const attempt = attemptOf(db, jobId);
  // Playwright MCP names the element clicked by `target`; older versions said `ref`.
  const target = args["target"] ?? args["ref"];
  const cleared = attempt.task === `task-${held.number}` && attempt.clearedAt !== null && attempt.submitRef !== null;
  if (!cleared) {
    if (attempt.submitClickedAt !== null || name !== "browser_click" || page.signIn || page.label === null || !sendsApplication(page.label)) return null;
    const ref = typeof target === "string" ? target : "its ref";
    return `Refused by the autopilot: "${page.label.slice(0, 80)}" looks like the control that sends the application for ${jobId}. Call ready_to_submit with submit_ref ${ref} first, then click it once.`;
  }
  const onSubmit = name === "browser_click" && target === attempt.submitRef;
  if (attempt.submitClickedAt !== null) {
    return onSubmit && page.url === attempt.submitPage ? `Refused by the autopilot: Submit was already clicked for ${jobId} at ${attempt.submitClickedAt}; never click it again. Call record_submission on the page it led to.` : null;
  }
  if (onSubmit) {
    keepAttempt(db, jobId, { ...attempt, submitClickedAt: at, submitPage: page.url });
    appendEvent(db, { subject: { kind: "job", id: jobId }, kind: "submit_clicked", who: "pipeline", reason: `the click on Submit (${attempt.submitRef}) was sent to the browser`, change: { from: attempt.clearedAt, to: at }, at });
    return null;
  }
  if (!ACTING.has(name)) return null;
  return `Refused by the autopilot: ${jobId} is cleared to submit, so the only action now is browser_click on the Submit control ${attempt.submitRef}. If the page changed, take a snapshot and call ready_to_submit again with the Submit control's new ref.`;
}
