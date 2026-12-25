// The base CVs kept in otium.db: one row per version of a role family's CV. Owns the table, the
// version rules (a draft is edited in place, an approved version is never changed, approving
// retires the one before it) and the events; what a base CV holds is shape.ts's.

import type { DatabaseSync } from "node:sqlite";

import { appendEvent } from "../core/events.ts";
import { Refusal } from "../core/refusal.ts";
import type { Change } from "../core/change.ts";
import { contentShape, type Content } from "./shape.ts";

export type Status = "draft" | "approved" | "retired";

export interface Base {
  id: string;
  version: number;
  family: string;
  titles: string[];
  status: Status;
  content: Content;
  approvedAt: string | null;
  at: string;
}

interface Row {
  id: string;
  version: number;
  family: string;
  titles: string;
  status: Status;
  content: string;
  approved_at: string | null;
  at: string;
}

const baseOf = (r: Row): Base => ({ id: r.id, version: r.version, family: r.family, titles: JSON.parse(r.titles) as string[], status: r.status, content: contentShape.parse(JSON.parse(r.content)), approvedAt: r.approved_at, at: r.at });

/** One version of a base CV, the newest when none is named; null when there is none. */
export function findBase(db: DatabaseSync, id: string, version?: number): Base | null {
  const row = (version === undefined
    ? db.prepare("SELECT * FROM core_base_cvs WHERE id = ? ORDER BY version DESC LIMIT 1").get(id)
    : db.prepare("SELECT * FROM core_base_cvs WHERE id = ? AND version = ?").get(id, version)) as Row | undefined;
  return row ? baseOf(row) : null;
}

/** The approved version of a base CV, the only one a job may be tailored from; null when none is approved. */
export function approvedBase(db: DatabaseSync, id: string): Base | null {
  const row = db.prepare("SELECT * FROM core_base_cvs WHERE id = ? AND status = 'approved'").get(id) as Row | undefined;
  return row ? baseOf(row) : null;
}

/** Every approved base CV, the ones a job may be tailored from. */
export function approvedBases(db: DatabaseSync): Base[] {
  return (db.prepare("SELECT * FROM core_base_cvs WHERE status = 'approved' ORDER BY id").all() as unknown as Row[]).map(baseOf);
}

export interface Listed {
  id: string;
  family: string;
  titles: string[];
  latest_version: number;
  latest_status: Status;
  approved_version: number | null;
  /** When the newest version was last written. */
  at: string;
  /** When the version in use was approved. */
  approved_at: string | null;
}

/** Every role family with its newest version and the version in use. */
export function listBases(db: DatabaseSync): Listed[] {
  const ids = db.prepare("SELECT DISTINCT id FROM core_base_cvs ORDER BY id").all() as { id: string }[];
  return ids.map(({ id }) => {
    const latest = findBase(db, id)!;
    const used = approvedBase(db, id);
    return { id, family: latest.family, titles: latest.titles, latest_version: latest.version, latest_status: latest.status, approved_version: used?.version ?? null, at: latest.at, approved_at: used?.approvedAt ?? null };
  });
}

const event = (c: Change, id: string, kind: string, from: string | null, to: string): void =>
  appendEvent(c.db, { subject: { kind: "base_cv", id }, kind, who: c.who, reason: c.reason, change: { from, to }, at: c.at });

/** Saves a new draft version of a role family; earlier drafts of it are retired, the approved version stays in use. */
export function saveDraft(c: Change, id: string, family: string, titles: string[], content: Content): number {
  const version = (findBase(c.db, id)?.version ?? 0) + 1;
  c.db.prepare("UPDATE core_base_cvs SET status = 'retired' WHERE id = ? AND status = 'draft'").run(id);
  c.db.prepare("INSERT INTO core_base_cvs (id, version, family, titles, status, content, who, at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)").run(id, version, family, JSON.stringify(titles), JSON.stringify(contentShape.parse(content)), c.who, c.at);
  event(c, id, "base_cv_drafted", version > 1 ? `version ${version - 1}` : null, `version ${version}`);
  return version;
}

/**
 * Changes the newest version: a draft in place, an approved one as a new draft (the approved version
 * stays in use until the draft is approved). Refused when `basedOn` is not the newest or the family is retired.
 */
export function changeBase(c: Change, id: string, basedOn: number, change: (b: Base) => { titles?: string[]; content: Content }): Base {
  const latest = findBase(c.db, id);
  if (!latest) throw new Refusal(`There is no base CV "${id}".`);
  if (latest.version !== basedOn) throw new Refusal(`The base CV "${id}" is at version ${latest.version}, not ${basedOn}. Read it again, then edit.`);
  if (latest.status === "retired") throw new Refusal(`The base CV "${id}" is retired. Draft it again to start a new version.`);
  const next = change(latest);
  const titles = next.titles ?? latest.titles;
  const content = JSON.stringify(contentShape.parse(next.content));
  if (latest.status === "draft") {
    c.db.prepare("UPDATE core_base_cvs SET titles = ?, content = ?, who = ?, at = ? WHERE id = ? AND version = ?").run(JSON.stringify(titles), content, c.who, c.at, id, latest.version);
    event(c, id, "base_cv_edited", `version ${latest.version}`, `version ${latest.version}`);
    return findBase(c.db, id, latest.version)!;
  }
  const version = latest.version + 1;
  c.db.prepare("INSERT INTO core_base_cvs (id, version, family, titles, status, content, who, at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)").run(id, version, latest.family, JSON.stringify(titles), content, c.who, c.at);
  event(c, id, "base_cv_edited", `version ${latest.version}`, `version ${version}`);
  return findBase(c.db, id, version)!;
}

/**
 * Approves a draft; the approved version before it is retired. Refused for a version that is not a draft or
 * has no headline, and, as a draft is edited in place, for one written again after `readAt`.
 */
export function approve(c: Change, id: string, version: number, readAt?: string): Base {
  const base = findBase(c.db, id, version);
  if (!base) throw new Refusal(`There is no base CV "${id}" at version ${version}.`);
  if (base.status !== "draft") throw new Refusal(`Version ${version} of "${id}" is ${base.status}, not a draft.`);
  if (readAt !== undefined && readAt !== base.at) throw new Refusal(`The draft of "${id}" has changed since you read it. Read it again, then approve it.`);
  if (base.content.headline === "") throw new Refusal(`Version ${version} of "${id}" has no headline. Edit it first.`);
  c.db.prepare("UPDATE core_base_cvs SET status = 'retired' WHERE id = ? AND status = 'approved'").run(id);
  c.db.prepare("UPDATE core_base_cvs SET status = 'approved', approved_at = ? WHERE id = ? AND version = ?").run(c.at, id, version);
  event(c, id, "base_cv_approved", `version ${version}`, "approved");
  return findBase(c.db, id, version)!;
}

/** Retires the approved version, so no job is tailored from this role family until a new one is approved. */
export function retire(c: Change, id: string): void {
  if (!findBase(c.db, id)) throw new Refusal(`There is no base CV "${id}".`);
  c.db.prepare("UPDATE core_base_cvs SET status = 'retired' WHERE id = ? AND status = 'approved'").run(id);
  event(c, id, "base_cv_retired", "approved", "retired");
}
