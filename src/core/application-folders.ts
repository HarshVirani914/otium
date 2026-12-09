// The application folders under applications/ on disk: where one may be touched, moving it
// to applications/_archive/ and back, deleting it. Pure filesystem; the entries are the ledger's business.

import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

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

/**
 * Moves an archived folder back to applications/ and returns its new path, or null when the folder
 * is not in the archive or is gone from disk. Throws when a folder of that name is in the way.
 */
export function restoreFolder(dataDir: string, folder: string): string | null {
  const src = resolveApplicationFolder(folder, dataDir);
  if (!src || !existsSync(src) || dirname(src) !== join(dataDir, "applications", "_archive")) return null;
  const dest = join(dataDir, "applications", basename(src));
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
