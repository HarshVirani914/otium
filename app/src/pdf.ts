// The PDFs the dashboard shows, as files for the Mac's own viewer, which reads nothing else. They are
// copies in a folder of the app that only the user can read, gone when the app quits.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Base64 of about 50 MB.
const LONGEST = 70_000_000;

/** Writes a PDF given as base64 into a folder of its own in `dir` and returns its path; null for anything that is no PDF. */
export function keepPdf(dir: string, name: unknown, content: unknown): string | null {
  if (typeof name !== "string" || typeof content !== "string" || content.length > LONGEST) return null;
  const bytes = Buffer.from(content, "base64");
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return null;
  const plain = name.replace(/\.pdf$/i, "").replace(/[/\\:\p{Cc}]+/gu, " ").replace(/^[.\s]+/, "").trim().slice(0, 60);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(mkdtempSync(join(dir, "pdf-")), `${plain || "Document"}.pdf`);
  writeFileSync(path, bytes, { mode: 0o600 });
  return path;
}

export const forgetPdfs = (dir: string): void => rmSync(dir, { recursive: true, force: true });
