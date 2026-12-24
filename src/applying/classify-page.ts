// What a page is, going by its URL and accessibility snapshot: a system with a runbook, a job
// board's own form, LinkedIn's Easy Apply, a login wall or no application form yet, and whether
// an Easy Apply review step shows the job's own CV. Owns those rules; what becomes of a job is the caller's.

import { readdirSync } from "node:fs";

import { onPosting } from "../boards/guard.ts";
import { siteOfUrl, SITES, type SiteOrigins } from "../boards/sites.ts";
import { readStaging } from "../documents/stage-files.ts";
import { escapeHtml } from "../util/html.ts";
import type { PageNode } from "../accounts/page.ts";
import { APPLICANT_FIELD, APPLY_ACTION_LABEL, APPLY_PATH, COMPANY_LINK_LABEL, EASY_APPLY_LABEL, LOGIN_URL, PASSWORD_FIELD, UPLOAD_LABEL } from "../boards/labels.ts";
import type { PageBrowser } from "../core/places.ts";
import { capturePage, type PageRead } from "./page.ts";
import { ApplyingError, coversHost, GENERIC, loadRunbook, type Runbook } from "./runbook.ts";

/** Where the runbooks are, and the origins that stand in for a system's hosts. */
export interface PageRules {
  runbooksDir: string;
  origins: Partial<Record<string, string>>;
}

/** The runbook for a job-board posting applied to on the board's own form. */
export const BOARD_FORM = "board-form";

/** The runbook (and system) for a LinkedIn posting applied to through Easy Apply. */
export const EASY_APPLY = "linkedin-easy-apply";

/** LinkedIn's Easy Apply flow, from a posting's own page, /jobs/view/{id}/ (under a configured origin's prefix in tests). */
export const LINKEDIN_POSTING_PATH = /^(.*\/jobs\/view\/[^/]+)(\/|$)/;

/** What a page is, read from its accessibility snapshot. Matches the page fixtures' kinds. */
export type PageKind = "form" | "form_in_modal" | "form_in_iframe" | "easy_apply" | "landing" | "login" | "error";

/** A page as page reading sees it: what it is, and the controls the route decision needs. */
export interface Reading {
  kind: PageKind;
  /** A password field shows, or the URL is a sign-in page. */
  login: boolean;
  /** A link or button to the company's own application page. */
  companyLink: boolean;
  /** LinkedIn's Easy Apply button. */
  easyApply: boolean;
}

/** Fields a person fills. A search box is none: careers pages have one beside every list. */
const FIELD_ROLES = new Set(["textbox", "combobox", "checkbox", "radio", "spinbutton", "listbox"]);
const PRESSED = new Set(["button", "link", "menuitem"]);

interface Scope {
  fields: number;
  applicant: number;
  upload: boolean;
}

/**
 * Reads what a page is from what the browser renders: form controls wherever they are (the top
 * page, a dialog, a frame), the controls that start an application, and a password field. A form
 * is a file upload, or three fields of which two ask for what an applicant gives with a control to
 * go on, or an applicant field on an apply page. A frame from an application system's host (an
 * embedded Greenhouse form) is a form even when its content could not be read.
 */
export function readPageKind(rules: PageRules, read: PageRead): Reading {
  const scopes = { top: newScope(), dialog: newScope(), frame: newScope() };
  let action = false;
  let password = false;
  let alert = false;
  let companyLink = false;
  let easyApply = false;
  const walk = (node: PageNode, where: keyof typeof scopes): void => {
    const here = node.role === "iframe" || /^f\d+e\d+$/.test(node.ref ?? "") ? "frame" : where === "top" && (node.role === "dialog" || node.role === "alertdialog") ? "dialog" : where;
    const scope = scopes[here];
    const label = `${node.name} ${node.own.join(" ")}`.replace(/\s+/g, " ").trim();
    if (FIELD_ROLES.has(node.role)) {
      scope.fields += 1;
      if (APPLICANT_FIELD.test(label)) scope.applicant += 1;
      if (node.role === "textbox" && PASSWORD_FIELD.test(label)) password = true;
    }
    if (PRESSED.has(node.role)) {
      if (node.role === "button" && UPLOAD_LABEL.test(label)) scope.upload = true;
      if (EASY_APPLY_LABEL.test(label)) easyApply = true;
      else if (COMPANY_LINK_LABEL.test(label)) companyLink = true;
      if (APPLY_ACTION_LABEL.test(label)) action = true;
    }
    if (node.role === "alert" && label !== "") alert = true;
    for (const child of node.children) walk(child, here);
  };
  for (const node of read.tree) walk(node, "top");

  const applyPage = URL.canParse(read.url) && APPLY_PATH.test(new URL(read.url).pathname);
  const isForm = (scope: Scope): boolean =>
    scope.upload || (scope.fields >= 3 && scope.applicant >= 2 && action) || (applyPage && scope.applicant >= 1);
  const host = URL.canParse(read.url) ? new URL(read.url).host : "";
  const embedded = read.frames.some((f) => URL.canParse(f) && new URL(f).host !== host && runbookForUrl(rules, f) !== undefined);
  const login = password || LOGIN_URL.test(read.url);
  const kind: PageKind = isForm(scopes.dialog)
    ? "form_in_modal"
    : isForm(scopes.frame) || embedded
      ? "form_in_iframe"
      : isForm(scopes.top)
        ? alert ? "error" : "form"
        : login
          ? "login"
          : easyApply
            ? "easy_apply"
            : "landing";
  return { kind, login, companyLink, easyApply };
}

function newScope(): Scope {
  return { fields: 0, applicant: 0, upload: false };
}

/**
 * What an application page found in selection is, from its URL and snapshot, by the same rules
 * the route stage uses; null when the page has no application form yet. A login wall counts as
 * found: it is where the job is applied to, and applying flags it.
 */
export function applicationPageKind(rules: PageRules, boardOrigins: SiteOrigins | undefined, read: PageRead): "runbook" | "board-form" | "linkedin-easy-apply" | "form" | "login-wall" | null {
  const site = siteOfUrl(read.url, boardOrigins);
  const reading = readPageKind(rules, read);
  if (site === "linkedin") {
    if (reading.login) return "login-wall";
    if (reading.companyLink) {
      throw new ApplyingError(
        "This LinkedIn posting links to the company's own application page, which is preferred: follow that link (Apply on company website) and record the page it leads to. Easy Apply is used only when it is the only way to apply.",
      );
    }
    return LINKEDIN_POSTING_PATH.test(new URL(read.url).pathname) && reading.easyApply ? "linkedin-easy-apply" : null;
  }
  if (runbookForUrl(rules, read.url)) return "runbook";
  // A company portal's sign-in is applied to with the generic runbook, which makes the account.
  if (reading.login) return site !== null ? "login-wall" : "form";
  if (reading.kind === "landing" || reading.kind === "easy_apply") return null;
  return site !== null ? "board-form" : "form";
}

/** What the agent does on a page that has no application form yet. */
export function noFormYet(url: string, again: string, giveUp: string): string {
  return (
    `${url} has no application form yet. Look for the way on and follow it: an apply or "Bewerben" button or link, a ` +
    `"continue to the company website" link, or this job in a careers portal's list (search it by title). Then call ` +
    `${again} on the page it opens. If a CAPTCHA or security check hides the way on, never solve it: search the ` +
    `employer's own careers site for the same job title instead. Only when the page offers no way to apply (an e-mail ` +
    `address only, or the job is gone) ${giveUp} and say what the page offers.`
  );
}

/**
 * The runbook whose hosts cover `url`, or whose configured origin (the mock site in tests)
 * it is under. The board-form runbook covers no host, and a runbook named after a job board
 * is never used: a board's own form gets board-form.
 */
export function runbookForUrl(config: PageRules, url: string): Runbook | undefined {
  const u = new URL(url);
  let files: string[];
  try {
    files = readdirSync(config.runbooksDir).filter((f) => f.endsWith(".yml")).sort();
  } catch {
    return undefined;
  }
  for (const file of files) {
    const system = file.slice(0, -".yml".length);
    if (system === BOARD_FORM || system === EASY_APPLY || system === GENERIC || (SITES as readonly string[]).includes(system)) continue;
    const runbook = loadRunbook(config.runbooksDir, system);
    if (!runbook) continue;
    if (coversHost(runbook, u.host) || underOrigin(config.origins[system], u)) return runbook;
  }
  return undefined;
}

function underOrigin(origin: string | undefined, u: URL): boolean {
  if (!origin || !URL.canParse(origin)) return false;
  const o = new URL(origin);
  const prefix = o.pathname.replace(/\/+$/, "");
  return u.host === o.host && (prefix === "" || u.pathname === prefix || u.pathname.startsWith(`${prefix}/`));
}

/**
 * Reads the Easy Apply review step open in the agent's tab: it must be the job's own
 * posting, and show the file name of the job's staged CV. A CV LinkedIn has stored shows
 * under its own name, so the check refuses it.
 */
export async function checkEasyApplyReview(browser: PageBrowser | null | undefined, stagingDir: string, app: { jobId: string; applyUrl: string }): Promise<void> {
  if (!browser) throw new ApplyingError("The browser proxy is not configured (AUTOPILOT_BROWSER_UPSTREAM), so the Easy Apply review step cannot be checked.");
  const cv = readStaging({ stagingDir }, app.jobId)?.documents.find((d) => d.id === "cv");
  if (!cv) throw new ApplyingError(`Job ${app.jobId} has no staged CV, so nothing is submitted through Easy Apply.`);
  const page = await capturePage(browser);
  if (!onPosting(page.url, app.applyUrl)) {
    throw new ApplyingError(`The browser shows ${page.url}, not the Easy Apply modal of job ${app.jobId}'s posting (${app.applyUrl}); open its review step there.`);
  }
  const shown = (name: string): boolean => page.html.includes(name) || page.html.includes(escapeHtml(name));
  if (!shown(cv.name)) {
    throw new ApplyingError(
      `The Easy Apply review step does not show the job's tailored CV ${cv.name}. Go back to the résumé step, upload ${cv.path} with browser_file_upload (never pick a CV LinkedIn has stored), and check the review step again.`,
    );
  }
}

/** Whether two URLs are the same page: host and path, without query, fragment or trailing slash. */
export function samePage(a: string, b: string): boolean {
  if (!URL.canParse(a) || !URL.canParse(b)) return false;
  const key = (s: string): string => {
    const u = new URL(s);
    return `${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
  };
  return key(a) === key(b);
}

