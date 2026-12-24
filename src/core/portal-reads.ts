// The reading of a portal as work an agent holds: taken when the portal is due or was asked for, held
// under a lease, and closed when the agent says it read the portal or was blocked. Owns the table of
// these reads and its events; which portals are due is Search's to say, and it reads nothing itself.

import type { DatabaseSync } from "node:sqlite";

import type { Site } from "../pacing/config.ts";
import { portalsDue, type PortalPlaces } from "../search/portals.ts";
import { autopilotOf, isWorking } from "./autopilot-state.ts";
import type { Change } from "./change.ts";
import { appendEvent } from "./events.ts";
import { Refusal } from "./refusal.ts";
import { recordRead } from "./source-state.ts";

const LEASE_MS = 30 * 60_000;

type State = "held" | "done" | "blocked" | "expired" | "cancelled";
type Row = { number: number; site: Site; state: State; holder: string; claimed_at: string; expires_at: string };

export interface PortalRead {
  id: string;
  site: Site;
  /** When the agent took it. */
  claimedAt: string;
  expiresAt: string;
}

const idOf = (number: number): string => `read-${number}`;
const toRead = (r: Row, expiresAt: string): PortalRead => ({ id: idOf(r.number), site: r.site, claimedAt: r.claimed_at, expiresAt });

function record(c: Change, site: Site, kind: string, from: State | null, to: State, reason: string): void {
  appendEvent(c.db, { subject: { kind: "source", id: site }, kind, who: c.who, reason, change: { from, to }, at: c.at });
}

function close(c: Change, r: Row, to: State, kind: string, reason: string): void {
  c.db.prepare("UPDATE core_portal_reads SET state = ? WHERE number = ?").run(to, r.number);
  record(c, r.site, kind, r.state, to, reason);
}

const leaseFrom = (at: string): string => new Date(Date.parse(at) + LEASE_MS).toISOString();

function renew(c: Change, r: Row): PortalRead {
  const expiresAt = leaseFrom(c.at);
  c.db.prepare("UPDATE core_portal_reads SET expires_at = ? WHERE number = ?").run(expiresAt, r.number);
  return toRead(r, expiresAt);
}

/** The one read an agent holds, if any. */
const held = (db: DatabaseSync): Row | undefined => db.prepare("SELECT * FROM core_portal_reads WHERE state = 'held'").get() as Row | undefined;

/** Whether an agent is reading a portal. */
export const readingPortal = (db: DatabaseSync): boolean => held(db) !== undefined;

export function anyReadOverdue(db: DatabaseSync, at: string): boolean {
  const r = held(db);
  return r !== undefined && r.expires_at <= at;
}

/** Closes a read whose agent went silent. The portal is due again at once, but not a second time in a row: that counts as a failed read, which waits. */
export function expireReads(c: Change): void {
  const r = held(c.db);
  if (!r || r.expires_at > c.at) return;
  const pipeline: Change = { ...c, who: "pipeline" };
  const before = c.db.prepare("SELECT state FROM core_portal_reads WHERE site = ? AND number < ? ORDER BY number DESC LIMIT 1").get(r.site, r.number) as { state: State } | undefined;
  close(pipeline, r, "expired", "portal_read_expired", `${idOf(r.number)}: the lease of ${r.holder} ran out`);
  // Only a company board can be gone for good, so when to give one up does not matter here.
  if (before?.state === "expired") recordRead(pipeline, r.site, 0, "two agents in a row did not finish reading it", Infinity);
}

/** The portals an agent could read now, the most urgent first: those asked for and, while Autopilot works, those that are due. */
export function readable(db: DatabaseSync, places: PortalPlaces, now: Date): Site[] {
  return portalsDue(db, places, now, isWorking(db) && autopilotOf(db).paused === null);
}

/** Whether an application is in the browser, which a portal would be read in too. */
const browserTaken = (db: DatabaseSync): boolean => db.prepare("SELECT 1 FROM core_tasks WHERE state = 'held' AND kind IN ('apply', 'route')").get() !== undefined;

/**
 * The portal read `holder` holds, or the most urgent of `sites`, which it then holds. Null when none
 * waits, when the holder works a job, or while an application is in the browser. One portal is
 * read at a time, in the one browser.
 */
export function claimRead(c: Change, holder: string, sites: () => Site[]): PortalRead | null {
  expireReads(c);
  const now = held(c.db);
  if (now) return now.holder === holder ? renew(c, now) : null;
  if (browserTaken(c.db) || c.db.prepare("SELECT 1 FROM core_tasks WHERE state = 'held' AND holder = ?").get(holder)) return null;
  const [site] = sites();
  if (site === undefined) return null;
  const { lastInsertRowid } = c.db.prepare("INSERT INTO core_portal_reads (site, state, holder, claimed_at, expires_at) VALUES (?, 'held', ?, ?, ?)").run(site, holder, c.at, leaseFrom(c.at));
  record(c, site, "portal_read_claimed", null, "held", `${idOf(Number(lastInsertRowid))} claimed by ${holder}`);
  return { id: idOf(Number(lastInsertRowid)), site, claimedAt: c.at, expiresAt: leaseFrom(c.at) };
}

/** The read a command is about, with its lease renewed; refused unless `holder` holds it and it is current. */
export function heldRead(c: Change, taskId: string, holder: string): PortalRead {
  const number = /^read-(\d+)$/.exec(taskId)?.[1];
  const r = number ? (c.db.prepare("SELECT * FROM core_portal_reads WHERE number = ?").get(Number(number)) as Row | undefined) : undefined;
  if (!r) throw new Refusal(`There is no task ${taskId}.`);
  const state: State = r.state === "held" && r.expires_at <= c.at ? "expired" : r.state;
  if (state !== "held") throw new Refusal(`Task ${taskId} is ${state} and no longer current. Ask next_task for one.`);
  if (r.holder !== holder) throw new Refusal(`Task ${taskId} is held by ${r.holder}, not ${holder}.`);
  return renew(c, r);
}

/** Closes a held read with what its holder reported. */
export function closeRead(c: Change, read: PortalRead, to: "done" | "blocked", reason: string): void {
  const r = c.db.prepare("SELECT * FROM core_portal_reads WHERE number = ?").get(Number(read.id.slice(5))) as Row;
  close(c, r, to, "portal_read_reported", `${read.id}: ${reason}`);
}

/** The portals agents read now. */
export const heldReads = (db: DatabaseSync): { holder: string; site: string }[] =>
  (db.prepare("SELECT holder, site FROM core_portal_reads WHERE state = 'held'").all() as { holder: string; site: string }[]).map(({ holder, site }) => ({ holder, site }));
