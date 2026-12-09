// The application folders under applications/ on disk: where one may be touched, moving it
// to applications/_archive/, deleting it. Pure filesystem; the entries are the ledger's business.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { parse } from "yaml";

import { normaliseCompany, sameRole } from "../discovery/dedupe.ts";
import { sameCompany } from "./ledger.ts";

export interface FolderFailure {
  folder: string;
  message: string;
}

/** A folder's absolute path, only when it lies inside applications/ (safety guard). */
export function resolveApplicationFolder(folder: string, dataDir: string): string | null {
  if (!folder) return null;
  const resolved = resolve(dataDir, folder);
  const rel = relative(join(dataDir, "applications"), resolved);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
  return resolved;
}

/**
 * Moves the folder to applications/_archive/ and returns its new path (relative to the
 * data directory), or null when there is nothing on disk to move. Throws when it cannot move.
 */
export function archiveFolder(dataDir: string, folder: string): string | null {
  const src = resolveApplicationFolder(folder, dataDir);
  if (!src || !existsSync(src)) return null;
  const archiveDir = join(dataDir, "applications", "_archive");
  mkdirSync(archiveDir, { recursive: true });
  const dest = join(archiveDir, basename(src));
  if (existsSync(dest)) throw new Error(`${relative(dataDir, dest)} already exists`);
  renameSync(src, dest);
  return relative(dataDir, dest);
}

/** Deletes the folder permanently (inside applications/ only); true when something was deleted. */
export function removeFolder(dataDir: string, folder: string): boolean {
  const dir = resolveApplicationFolder(folder, dataDir);
  if (!dir || !existsSync(dir)) return false;
  rmSync(dir, { recursive: true, force: true });
  return true;
}

const SIMILAR_ROLE = 0.75;

/** The company, role and addresses a folder's job_posting.md records, or null when it has none. */
function postingOf(dir: string): { company: string; role: string; url: string } | null {
  try {
    const text = readFileSync(join(dir, "job_posting.md"), "utf8");
    const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
    const front = head ? (parse(head) as Record<string, unknown> | null) : null;
    if (!front) return null;
    const str = (v: unknown): string => (typeof v === "string" ? v : "");
    return { company: str(front["company"]), role: str(front["role"]), url: str(front["url"]) };
  } catch {
    return null;
  }
}

/**
 * The folder an earlier run already made for this posting, newest first, or null. A posting
 * comes back under a new job number every run, so the folder is found by what its
 * job_posting.md says (same address, or same company and a near-identical role), never by name.
 * A folder in `taken` belongs to another job and is not offered.
 */
export function folderOfPosting(dataDir: string, posting: { company: string; role: string; urls: string[] }, taken: Set<string>): string | null {
  const base = join(dataDir, "applications");
  let names: string[];
  try {
    names = readdirSync(base).filter((n) => !n.startsWith("_") && !taken.has(n));
  } catch {
    return null;
  }
  const company = normaliseCompany(posting.company);
  const urls = posting.urls.filter((u) => u !== "");
  const found = names.flatMap((name) => {
    const dir = join(base, name);
    const recorded = statSync(dir).isDirectory() ? postingOf(dir) : null;
    if (!recorded) return [];
    const sameCo = company === "" || sameCompany(normaliseCompany(recorded.company), company);
    const sameAddress = recorded.url !== "" && urls.includes(recorded.url);
    // A listing address alone is not enough across companies: one board page serves many.
    const same = sameCo && (sameAddress || sameRole(recorded.role, posting.role, SIMILAR_ROLE));
    return same ? [{ name, at: statSync(join(dir, "job_posting.md")).mtimeMs }] : [];
  });
  return found.sort((a, b) => b.at - a.at)[0]?.name ?? null;
}

/**
 * Groups of folders that hold the same posting, each with the newest first; a group of one is
 * not returned. A folder in `pinned` (the ledger points at it) is kept: it is the canonical one,
 * or, with several pinned, none of them is a spare.
 */
export function duplicateFolders(dataDir: string, pinned: Set<string> = new Set()): { canonical: string; spares: string[] }[] {
  const base = join(dataDir, "applications");
  const folders = readdirSync(base)
    .filter((n) => !n.startsWith("_") && statSync(join(base, n)).isDirectory())
    .map((name) => ({ name, posting: postingOf(join(base, name)), at: statSync(join(base, name)).mtimeMs }))
    .filter((f): f is { name: string; posting: NonNullable<ReturnType<typeof postingOf>>; at: number } => f.posting !== null && f.posting.company !== "")
    .sort((a, b) => b.at - a.at);
  const groups: { canonical: string; spares: string[] }[] = [];
  const placed = new Set<string>();
  for (const f of folders) {
    if (placed.has(f.name)) continue;
    const company = normaliseCompany(f.posting.company);
    const same = folders.filter((g) => g !== f && !placed.has(g.name) && sameCompany(normaliseCompany(g.posting.company), company) && (g.posting.role === f.posting.role || sameRole(g.posting.role, f.posting.role, SIMILAR_ROLE)));
    if (same.length === 0) continue;
    for (const g of [f, ...same]) placed.add(g.name);
    const all = [f, ...same].map((g) => g.name);
    const canonical = all.find((n) => pinned.has(n)) ?? f.name;
    const spares = all.filter((n) => n !== canonical && !pinned.has(n));
    if (spares.length > 0) groups.push({ canonical, spares });
  }
  return groups;
}
