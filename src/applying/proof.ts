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
// One entry of a list: a table row, a list item or an ARIA row. Title and status must share one.
const ROW = /<(tr|li)\b[^>]*>([\s\S]*?)<\/\1>|<[a-z]+\b[^>]*\brole\s*=\s*["']row["'][^>]*>([\s\S]*?)(?=<[a-z]+\b[^>]*\brole\s*=\s*["']row["']|$)/gi;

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
    const status = listedAsApplied(doc.html, job.role);
    if (status !== null) return { level: "medium", by: "status-list", url: doc.url, evidence: status };
  }
  return null;
}

/**
 * The job's whole title and a sent status in one row of a list of applications ("Data Intern |
 * R-1 | Under Review"), or null. A title and a status in different rows, or loose in the page's
 * text, prove nothing.
 */
export function listedAsApplied(html: string, role: string): string | null {
  const title = role.toLowerCase().replace(/\s+/g, " ").trim();
  if (title.length < 4) return null;
  for (const m of html.matchAll(ROW)) {
    const row = visibleText(m[2] ?? m[3] ?? "");
    if (!row.includes(title)) continue;
    const status = APPLIED_STATUS.exec(row.replace(title, " "));
    if (status) return `${title} … ${status[0]}`;
  }
  return null;
}
