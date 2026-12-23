// Moving the old tracker into the ledger: the rows of its table, once, and a tracker.yml of a
// much older version whenever one is there. Owns reading those two and nothing afterwards: the
// table is dropped once its rows are kept, with a copy left as a file, and tracker.yml is renamed.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { parse } from "yaml";

import { errorMessage } from "../util/error.ts";
import { appendEvent } from "./events.ts";
import { importOldStores, keepFiles, ledgerJob } from "./ledger.ts";
import type { OldRow } from "./old-stores.ts";
import { Refusal } from "./refusal.ts";
import type { Change } from "./change.ts";
import { isChannel, isStatus, keyOf, type Channel, type TrackerStatus } from "./statuses.ts";

export interface TrackerRow {
  company: string;
  role: string;
  folder: string;
  source_url: string;
  status: TrackerStatus;
  verdict: string;
  date_added: string;
  date_status_changed: string;
  archived: boolean;
  channel: Channel;
  notes: string;
}

const text = (v: unknown): string => (v === undefined || v === null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

function rowOf(r: Record<string, unknown>): TrackerRow {
  const status = r["status"];
  const channel = r["channel"];
  return {
    company: text(r["company"]),
    role: text(r["role"]),
    folder: text(r["folder"]),
    source_url: text(r["source_url"]),
    // The old tracker's Queued was a drafted job waiting for the user's yes, which no job does now.
    status: isStatus(status) ? status : status === "Queued" ? "Drafting" : "Evaluated",
    verdict: text(r["verdict"]),
    date_added: text(r["date_added"]),
    date_status_changed: text(r["date_status_changed"]),
    archived: Boolean(r["archived"]),
    channel: isChannel(channel) ? channel : "manual",
    notes: text(r["notes"]),
  };
}

const ymlOf = (dataDir: string): string => join(dataDir, "applications", "tracker.yml");

/** The rows of a tracker.yml, none when there is no file; refused when it cannot be read as a list of applications. */
export function readTrackerYml(dataDir: string): TrackerRow[] {
  const file = ymlOf(dataDir);
  if (!existsSync(file)) return [];
  let doc: unknown;
  try {
    doc = parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Refusal(`Cannot read the tracker ${file}: ${errorMessage(error)}`);
  }
  if (doc !== null && doc !== undefined && !Array.isArray(doc)) throw new Refusal(`The tracker ${file} is not a list of applications.`);
  return ((doc ?? []) as unknown[]).map((row, i) => {
    const r = typeof row === "object" && row !== null ? (row as Record<string, unknown>) : {};
    if (typeof r["company"] !== "string" || typeof r["role"] !== "string") throw new Refusal(`Tracker row ${i + 1} in ${file} has no company or role.`);
    return rowOf(r);
  });
}

/** Takes the rows into the ledger, with what only the tracker held. */
function take(c: Change, rows: TrackerRow[]): void {
  const old: OldRow[] = [];
  const unstored: { ref: string; why: string }[] = [];
  for (const e of rows) {
    const ref = keyOf(e.company, e.role);
    if (e.company.trim() === "" || e.role.trim() === "") unstored.push({ ref, why: "it has no company or role" });
    else old.push({ ref, company: e.company, role: e.role, url: e.source_url, status: e.status, changed: e.date_status_changed, channel: e.channel, notes: e.notes, folder: e.folder });
  }
  importOldStores(c, [{ source: "tracker", found: true, rows: old, unstored }]);

  const entries = new Map<number, TrackerRow[]>();
  const numberOf = c.db.prepare("SELECT number FROM core_ledger_names WHERE source = 'tracker' AND ref = ?");
  for (const row of [...rows].sort((a, b) => a.date_status_changed.localeCompare(b.date_status_changed))) {
    const found = numberOf.get(keyOf(row.company, row.role)) as { number: number } | undefined;
    if (found) entries.set(found.number, [...(entries.get(found.number) ?? []), row]);
  }
  for (const [number, held] of entries) {
    const id = `job-${number}`;
    const before = ledgerJob(c.db, id);
    const folder = held.findLast((r) => r.folder !== "")?.folder;
    keepFiles(c, id, { folder, verdict: held.findLast((r) => r.verdict !== "")?.verdict, archived: held.every((r) => r.archived) });
    // Several rows can be one role to the ledger: nothing any of them said is dropped.
    const notes = held.map((r) => r.notes).reduce((all, note) => (note === "" || all.includes(note) ? all : all === "" ? note : `${all}\n${note}`), before.notes);
    const added = held.map((r) => r.date_added).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0];
    const addedAt = added !== undefined && added < before.addedAt.slice(0, 10) ? `${added}T00:00:00.000Z` : before.addedAt;
    // The move is no news about the application, so it keeps its place in the list.
    c.db.prepare("UPDATE core_ledger SET notes = ?, added_at = ?, updated_at = ? WHERE number = ?").run(notes, addedAt, before.updatedAt, number);
  }
}

/** Drops the old table. A copy is written first, so that a row the ledger could not take is not lost. */
function drop(db: DatabaseSync, dataDir: string, rows: Record<string, unknown>[]): void {
  if (rows.length > 0) {
    const folder = join(dataDir, "backup");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    let file = join(folder, "applications-table.json");
    for (let n = 2; existsSync(file); n++) file = join(folder, `applications-table-${n}.json`);
    writeFileSync(file, `${JSON.stringify(rows, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  }
  db.exec("DROP TABLE applications");
}

/**
 * Moves what the old tracker holds into the ledger, in the caller's transaction. Call what it
 * returns after the commit. A tracker.yml that cannot be read is left alone, for preflight to
 * report, so that opening never fails for it.
 */
export function moveTracker(db: DatabaseSync, dataDir: string): () => void {
  const c: Change = { db, who: "cli", reason: "moved from the tracker", at: new Date().toISOString() };
  const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'applications'").get();
  if (table) {
    const held = db.prepare("SELECT * FROM applications ORDER BY date_added, id").all() as Record<string, unknown>[];
    if (!db.prepare("SELECT 1 FROM core_events WHERE kind = 'tracker_moved'").get()) {
      const rows = held.map(rowOf);
      take(c, rows);
      appendEvent(db, { subject: { kind: "source", id: "tracker" }, kind: "tracker_moved", who: c.who, reason: c.reason, change: { from: "in use", to: `${rows.length} rows` }, at: c.at });
    }
    drop(db, dataDir, held);
  }
  const file = ymlOf(dataDir);
  if (!existsSync(file)) return () => undefined;
  let rows: TrackerRow[];
  try {
    rows = readTrackerYml(dataDir);
  } catch (error) {
    if (error instanceof Refusal) return () => undefined;
    throw error;
  }
  take(c, rows);
  return () => {
    let backup = `${file}.imported`;
    for (let n = 2; existsSync(backup); n++) backup = `${file}.imported-${n}`;
    try {
      renameSync(file, backup);
    } catch {
      // A second process renamed it first.
    }
  };
}
