// How sure the pipeline is that an application went out, read from the page after Submit and its
// frames: strong (the system's own confirmation URL or marker), medium (confirmation wording, or
// the job listed as applied, on the job's own site with the form gone), or no proof from the page.
// It reads pages only; mail proof and recording the level belong to the apply stage.

import { belongs, type Captured, type Frame } from "./page.ts";
import { confirmationText, formOpen, isSuccess, visibleText, type Runbook } from "./runbook.ts";

/** Strong: the system's own confirmation. Medium: wording or a status on the job's own site. Weak: only the agent says so. */
export type ProofLevel = "strong" | "medium" | "weak";

/** What showed the submission on the page. */
export type PageProofBy = "url" | "page-state" | "page-text" | "status-list";

export interface PageProof {
  level: "strong" | "medium";
  by: PageProofBy;
  /** The document that showed it: the top page or one of its frames. */
  url: string;
  /** What it said, for the record: the phrase, the status line or the rule. */
  evidence: string;
}

export interface ProofJob {
  applyUrl: string;
  /** The job's title as the ledger has it, to find it in a portal's list of applications. */
  role: string;
}

// A candidate portal's list of applications shows each one's status; these say it was sent.
const APPLIED_STATUS = /\b(under review|in review|submitted|application received|in prüfung|eingegangen|beworben|in bearbeitung|bewerbung eingegangen)\b/;
/** How far after the job's title its status may stand in the list's text. */
const STATUS_REACH = 200;

const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host.toLowerCase() : "");

/**
 * The strongest proof the page shows, or null when it shows none. Only documents on the job's
 * own site count (its apply host or its runbook's hosts), so a page or frame from anywhere else
 * proves nothing. Medium proof also needs every such document to be free of the form.
 */
export function pageProof(runbook: Runbook, page: Captured, job: ProofJob): PageProof | null {
  const docs: Frame[] = [page, ...page.frames].filter((d) => belongs(job, runbook, hostOf(d.url)));
  for (const doc of docs) {
    const shown = isSuccess(runbook, doc.url, doc.html);
    if (shown.by !== null) return { level: "strong", by: shown.by, url: doc.url, evidence: shown.by === "url" ? (runbook.success.urlPattern ?? "") : "page marker" };
  }
  if (docs.some((d) => formOpen(d.html))) return null;
  for (const doc of docs) {
    const phrase = confirmationText(doc.html);
    if (phrase !== null) return { level: "medium", by: "page-text", url: doc.url, evidence: phrase };
  }
  for (const doc of docs) {
    const status = listedAsApplied(visibleText(doc.html), job.role);
    if (status !== null) return { level: "medium", by: "status-list", url: doc.url, evidence: status };
  }
  return null;
}

/** The job's title followed by a sent status in a list of applications ("Data Intern ... Under Review"), or null. */
export function listedAsApplied(text: string, role: string): string | null {
  const title = role.toLowerCase().replace(/\s+/g, " ").trim();
  if (title.length < 4) return null;
  let at = text.indexOf(title);
  while (at !== -1) {
    const after = text.slice(at + title.length, at + title.length + STATUS_REACH);
    const status = APPLIED_STATUS.exec(after);
    if (status) return `${title} … ${status[0]}`;
    at = text.indexOf(title, at + 1);
  }
  return null;
}
