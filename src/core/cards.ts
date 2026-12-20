// The story cards an earlier Otium kept as approved text versions, until the base CVs replace
// stories. Owns reading them and the user data paths the core hands to what reads files; the
// profile is not here: it is core_profile's. A card is never changed.

import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { dataPaths, type DataPaths } from "../config/data-dir.ts";
import { cvDirFor } from "../profile/cv-handoff.ts";
import { keptDocuments } from "./documents.ts";
import { Refusal } from "./refusal.ts";

const CARD = /^stories\/([A-Za-z0-9][A-Za-z0-9._-]*)\.yml$/;

export const cardShape = z.strictObject({ path: z.string(), version: z.number().int(), at: z.string(), who: z.string(), note: z.string() });
export const cardDetailShape = z.strictObject({ ...cardShape.shape, content: z.string() });

interface Row {
  path: string;
  version: number;
  content: string;
  who: string;
  note: string;
  at: string;
}

/** The newest version of every card, by name. */
export const cardRows = (db: DatabaseSync): Row[] =>
  (db.prepare("SELECT * FROM core_story_cards f WHERE path LIKE 'stories/%' AND version = (SELECT MAX(version) FROM core_story_cards g WHERE g.path = f.path) ORDER BY path").all() as unknown as Row[]).filter((r) => CARD.test(r.path));

/** The id of a card from its path, or null for a path that is not a card. */
export const cardId = (path: string): string | null => CARD.exec(path)?.[1] ?? null;

export function listCards(db: DatabaseSync): z.infer<typeof cardShape>[] {
  return cardRows(db).map(({ path, version, at, who, note }) => ({ path, version, at, who, note }));
}

/** The newest version of one card; refused when none is kept as that path. */
export function cardOf(db: DatabaseSync, path: string): z.infer<typeof cardDetailShape> {
  const row = cardRows(db).find((r) => r.path === path);
  if (!row) throw new Refusal(`No story card is kept as ${path}.`);
  const { version, at, who, note, content } = row;
  return { path, version, at, who, note, content };
}

/** The user data paths the core reads: the documents kept in otium.db, and for the CV builder a directory made from the kept profile. */
export function userPaths(dataDir: string, env: Record<string, string | undefined>): DataPaths & { cvDir: string } {
  const own = dataPaths({ ...env, AUTOPILOT_DATA: resolve(dataDir), AUTOPILOT_RESUMES: "" });
  const kept = keptDocuments(own.dataDir);
  const files = kept ? { ...own, documentsDir: kept.documentsDir } : own;
  return { ...files, cvDir: cvDirFor(files.dataDir) };
}
