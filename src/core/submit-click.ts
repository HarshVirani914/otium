// The Submit click as the browser proxy sees it: after ready_to_submit cleared a job, the proxy
// asks here before it passes an agent's call on. The click on the cleared control is recorded as
// sent before it reaches the browser, every other action is refused until then, and a second
// click on the same control after it. Without a clearance, or with no application under way, a click
// on a control whose label says it sends the application is refused, so none is sent unrecorded. Owns that record;
// clearing a job is the apply stage's.

import type { DatabaseSync } from "node:sqlite";

import { SENDS_LABEL, SENDS_OTHER } from "../boards/labels.ts";
import { samePage } from "../boards/tabs.ts";
import { offWords } from "../settings/parts.ts";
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
  /** The names of the page's buttons. */
  buttons?: string[];
  /** The browser session the call comes from. */
  session?: string | null;
}

/** Keys that press the focused control or send the form it is in. */
const PRESSES = new Set(["Enter", "NumpadEnter", "Return", "\r", "\n", "Space", " "]);

/** Whether a call presses a key that can send the page's application form without a click on its control. */
function sendsByKey(name: string, args: Record<string, unknown>, page: SubmitPage): boolean {
  const key = String(args["key"] ?? "");
  const presses =
    (name === "browser_press_key" && (PRESSES.has(key) || PRESSES.has(key.split("+").at(-1) as string))) ||
    (name === "browser_type" && (args["submit"] === true || (args["slowly"] === true && /[\r\n]/.test(String(args["text"] ?? "")))));
  return presses && !page.signIn && (page.buttons ?? []).some(sendsApplication);
}

/** Whether a control with this label most likely sends the application. "Apply" and "Bewerben" do not: they usually open the form. */
export function sendsApplication(label: string): boolean {
  const text = label.replace(/\s+/g, " ").trim();
  return SENDS_LABEL.test(text) && !SENDS_OTHER.test(text);
}

const NOT_YOURS = "there is no application of yours under way: its task ended or was taken back. Leave the page and ask next_task.";

/**
 * What the browser proxy asks before it passes an agent's call on: the job being applied to
 * now, if cleared and not clicked yet, takes the click on its Submit control and nothing else;
 * that click is recorded as sent before it reaches the browser. After it, a second click on the
 * same control on the same page is refused. With `off`, sending is switched off and the first
 * click is refused too. Returns the refusal, or null to pass the call on.
 */
export function submitClick(db: DatabaseSync, name: string, args: Record<string, unknown>, page: SubmitPage, at: string, off = false): string | null {
  const held = db.prepare("SELECT number, job FROM core_tasks WHERE kind = 'apply' AND state = 'held' ORDER BY number DESC LIMIT 1").get() as { number: number; job: number } | undefined;
  const sends = name === "browser_click" && !page.signIn && page.label !== null && sendsApplication(page.label);
  if (!held) {
    if (sends) return `Refused by the autopilot: "${page.label?.slice(0, 80)}" looks like the control that sends an application, and ${NOT_YOURS}`;
    return sendsByKey(name, args, page) ? `Refused by the autopilot: that key can send the application form on this page, and ${NOT_YOURS} For anything else on the page, click its own control.` : null;
  }
  const jobId = `job-${held.job}`;
  let attempt = attemptOf(db, jobId);
  const session = page.session ?? null;
  const own = attempt.task === `task-${held.number}`;
  // The agent that opens the task's form is the one that works it, also when it comes back in a new session.
  // One that finds the form open already, as in a tab left for the user, is it too, unless another has opened it.
  const forms = [attempt.formUrl, attempt.leftTab?.url].filter((u) => typeof u === "string");
  const opens = name === "browser_navigate" && forms.some((u) => samePage(String(args["url"] ?? ""), u));
  const there = attempt.session === null && page.url !== null && forms.some((u) => samePage(page.url as string, u));
  if (own && session !== null && attempt.clearedAt === null && (opens || there)) {
    keepAttempt(db, jobId, (attempt = { ...attempt, session }));
  }
  if (own && attempt.session !== null && session !== attempt.session && (sends || sendsByKey(name, args, page))) {
    return `Refused by the autopilot: another agent is applying to ${jobId}, and this can send an application. If the task is yours, open its form ${attempt.formUrl} in this browser first; if not, leave the page and ask next_task.`;
  }
  // Playwright MCP names the element clicked by `target`; older versions said `ref`.
  const target = args["target"] ?? args["ref"];
  if (own && session !== null && attempt.session === null && sendsByKey(name, args, page)) {
    return `Refused by the autopilot: that key can send the application form on this page, and the form of ${jobId} has not been opened in this browser. If this is its form, click the control you mean instead of pressing the key; if not, leave the page.`;
  }
  const cleared = own && attempt.clearedAt !== null && attempt.submitRef !== null;
  if (!cleared) {
    if (!sends) return null;
    if (attempt.submitClickedAt !== null) return `Refused by the autopilot: Submit was already clicked for ${jobId} at ${attempt.submitClickedAt}; never click it again. Call record_submission on the page it led to, or report_task with needs_you.`;
    const ref = typeof target === "string" ? target : "its ref";
    return `Refused by the autopilot: "${page.label?.slice(0, 80)}" looks like the control that sends the application for ${jobId}. Call ready_to_submit with submit_ref ${ref} first, then click it once.`;
  }
  const onSubmit = name === "browser_click" && target === attempt.submitRef;
  // Another session is another agent's page, where the same ref is another application's button.
  if ((onSubmit || sends) && session !== attempt.clearedSession) {
    return `Refused by the autopilot: this is not the browser session that was cleared for ${jobId}. If the task is yours, take a snapshot of its form and call ready_to_submit again; if not, leave the page and ask next_task.`;
  }
  if (attempt.submitClickedAt !== null) {
    return (onSubmit && page.url === attempt.submitPage) || sendsByKey(name, args, page) ? `Refused by the autopilot: Submit was already clicked for ${jobId} at ${attempt.submitClickedAt}; never click it again. Call record_submission on the page it led to.` : null;
  }
  // A ref names a control of one page only.
  if (onSubmit && attempt.clearedPage !== null && page.url !== null && !samePage(page.url, attempt.clearedPage)) {
    return `Refused by the autopilot: this is not the page that was cleared for ${jobId}. On its form, take a snapshot and call ready_to_submit again.`;
  }
  if (onSubmit && off) return `Refused by the autopilot: ${offWords("apply").what} Nothing is sent for ${jobId}. Leave the page as it is and stop.`;
  if (onSubmit) {
    keepAttempt(db, jobId, { ...attempt, submitClickedAt: at, submitPage: page.url });
    appendEvent(db, { subject: { kind: "job", id: jobId }, kind: "submit_clicked", who: "pipeline", reason: `the click on Submit (${attempt.submitRef}) was sent to the browser`, change: { from: attempt.clearedAt, to: at }, at });
    return null;
  }
  if (!ACTING.has(name)) return null;
  return `Refused by the autopilot: ${jobId} is cleared to submit, so the only action now is browser_click on the Submit control ${attempt.submitRef}. If the page changed, take a snapshot and call ready_to_submit again with the Submit control's new ref.`;
}
