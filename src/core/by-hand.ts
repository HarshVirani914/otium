// The ledger as the user keeps it by hand (`otium tracker`): which entries are theirs, finding
// one by what they type, and putting its files away. Owns that view; it needs no service, and
// every change goes through the ledger's own writes.

import { basename } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { archiveFolder, removeFolder, restoreFolder, type FolderFailure } from "./application-folders.ts";
import { openCoreDatabase, transaction } from "./db.ts";
import { addByHand, APPLICATION_STATUSES, findInLedger, keepFiles, keepNotes, keepUrl, ledgerJob, ledgerJobs, setChannel, setStatus, type LedgerJob } from "./ledger.ts";
import type { Change } from "./runs.ts";
import { CHANNELS, isChannel, isStatus, keyOf, TRACKER_STATUSES, type Channel, type TrackerStatus } from "./statuses.ts";
import { readTrackerYml } from "./tracker-move.ts";

/** Runs `work` as one change of the user's on their ledger; refused while a tracker.yml waits that cannot be read. */
export function byHand<T>(dataDir: string, work: (change: Change) => T): T {
  const db = openCoreDatabase(dataDir);
  try {
    readTrackerYml(dataDir);
    return transaction(db, () => work({ db, who: "cli", reason: "otium tracker", at: new Date().toISOString() }));
  } finally {
    db.close();
  }
}

/** The entries the user keeps, oldest first: what they added or applied to, not what a run only looked at. Archived ones only with `all`. */
export function tracked(db: DatabaseSync, options: { all?: boolean } = {}): LedgerJob[] {
  return ledgerJobs(db)
    .filter((j) => j.folder !== "" || j.origins.some((o) => o.source === "tracker" || o.source === "manual") || (APPLICATION_STATUSES as readonly string[]).includes(j.status))
    .filter((j) => options.all || !j.archived)
    .sort((a, b) => a.addedAt.slice(0, 10).localeCompare(b.addedAt.slice(0, 10)) || Number(a.id.slice(4)) - Number(b.id.slice(4)));
}

/** The one entry a folder name, a folder path or a part of "company role" names; throws when none or several do. */
export function one(db: DatabaseSync, query: string): LedgerJob {
  const entries = tracked(db, { all: true });
  const q = query.toLowerCase().trim();
  const byFolder = entries.filter((e) => e.folder && (basename(e.folder).toLowerCase() === q || e.folder.toLowerCase() === q));
  const hits = byFolder.length ? byFolder : entries.filter((e) => `${e.company} ${e.role}`.toLowerCase().includes(q));
  if (hits.length === 0) throw new Error(`no application matches "${query}"`);
  if (hits.length > 1) throw new Error(`"${query}" matches ${hits.length} applications:\n${hits.map((e) => `  ${e.company} — ${e.role} (${e.folder})`).join("\n")}\nUse the folder name.`);
  return hits[0] as LedgerJob;
}

export interface Put {
  company: string;
  role: string;
  url?: string | undefined;
  folder?: string | undefined;
  status?: string | undefined;
  verdict?: string | undefined;
  channel?: string | undefined;
}

function checkStatus(status: string): TrackerStatus {
  if (!isStatus(status)) throw new Error(`invalid status "${status}" — use one of ${TRACKER_STATUSES.join(", ")}`);
  return status;
}

/** Adds the entry, or changes what is named on the one the ledger already holds for the role; throws when that one has another folder. */
export function put(c: Change, entry: Put): LedgerJob {
  const status = entry.status === undefined ? undefined : checkStatus(entry.status);
  if (entry.channel !== undefined && !isChannel(entry.channel)) throw new Error(`invalid channel "${entry.channel}" — use one of ${CHANNELS.join(", ")}`);
  const channel = entry.channel as Channel | undefined;
  const role = { company: entry.company, role: entry.role, url: entry.url ?? "" };
  const known = findInLedger(c.db, role);
  if (known) {
    // Only the same role may be changed by an add: a near title or a shared posting address can be another application.
    const same = known.origins.some((o) => keyOf(o.company, o.role) === keyOf(role.company, role.role));
    if (!same && !(entry.folder && known.folder === entry.folder)) {
      throw new Error(`the ledger already has ${known.company} — ${known.role}${known.folder ? ` in ${known.folder}` : ""}, which looks like this role (${known.status}); change that one with \`otium tracker set\`, or name a role that tells them apart`);
    }
  }
  const id = known?.id ?? addByHand(c, { ...role, status: status ?? "Drafting" }, channel).id;
  if (known) {
    if (status) setStatus(c, id, status);
    if (channel) setChannel(c.db, id, channel);
    if (entry.url) keepUrl(c.db, id, entry.url);
  }
  keepFiles(c, id, { folder: entry.folder, verdict: entry.verdict });
  return ledgerJob(c.db, id);
}

/** Sets the status of the one entry a query names. */
export function setByQuery(c: Change, query: string, status: string): { before: LedgerJob; after: LedgerJob } {
  const checked = checkStatus(status);
  const before = one(c.db, query);
  setStatus(c, before.id, checked);
  return { before, after: ledgerJob(c.db, before.id) };
}

/** Replaces the note of the one entry a query names. */
export function noteByQuery(c: Change, query: string, notes: string): LedgerJob {
  const entry = one(c.db, query);
  keepNotes(c, entry.id, notes);
  return entry;
}

/** Moves the folders to applications/_archive/ and marks the entries archived; a folder that cannot be moved leaves its entry alone. */
export function archive(c: Change, dataDir: string, targets: LedgerJob[]): { moved: string[]; errors: FolderFailure[] } {
  const moved: string[] = [];
  const errors: FolderFailure[] = [];
  for (const target of targets.filter((t) => !t.archived)) {
    try {
      const dest = archiveFolder(dataDir, target.folder);
      if (dest) moved.push(dest);
      keepFiles(c, target.id, { folder: dest ?? target.folder, archived: true });
    } catch (error) {
      errors.push({ folder: target.folder, message: (error as Error).message });
    }
  }
  return { moved, errors };
}

/** Moves archived folders back and takes the entries out of the archive; a folder that cannot be moved leaves its entry archived. */
export function restore(c: Change, dataDir: string, targets: LedgerJob[]): { moved: string[]; errors: FolderFailure[] } {
  const moved: string[] = [];
  const errors: FolderFailure[] = [];
  for (const target of targets.filter((t) => t.archived)) {
    try {
      const dest = restoreFolder(dataDir, target.folder);
      if (dest) moved.push(dest);
      keepFiles(c, target.id, { folder: dest ?? target.folder, archived: false });
    } catch (error) {
      errors.push({ folder: target.folder, message: (error as Error).message });
    }
  }
  return { moved, errors };
}

/**
 * Deletes the folders for good and puts the entries away. The entries stay, so that no run
 * applies to the same role again; a folder that cannot be deleted leaves its entry alone.
 */
export function remove(c: Change, dataDir: string, targets: LedgerJob[]): { removed: string[]; errors: FolderFailure[] } {
  const removed: string[] = [];
  const errors: FolderFailure[] = [];
  for (const target of targets) {
    try {
      if (removeFolder(dataDir, target.folder)) removed.push(target.folder);
      keepFiles(c, target.id, { folder: "", archived: true });
    } catch (error) {
      errors.push({ folder: target.folder, message: (error as Error).message });
    }
  }
  return { removed, errors };
}
