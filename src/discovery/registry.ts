// The company registry: companies with their
// application system and board, from four kinds of source:
//
// - the seed lists vendored under registry/seeds/ (work-in-germany's config.yml and
//   ats-scrapers' ats-companies CSVs; registry/seeds/README.md records their
//   provenance and licences);
// - companies.yml, the companies the user adds by hand (source `manual`);
// - boards discovered from the apply URLs of the postings discovery reads.
//
// This module reads the lists; recognising a board is jobs/boards.ts, and the store keeps the
// entries with their sources and live, dead or pruned status.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parse } from "yaml";

import { type BoardRef, type BoardSystem, canonicalBoard } from "../jobs/boards.ts";
import { companiesDocument } from "../settings/documents.ts";
import { readDocument, type SettingsReader } from "../settings/source.ts";
import { errorMessage } from "../util/error.ts";

export const REGISTRY_SOURCES = ["work-in-germany", "ats-scrapers", "manual", "discovered"] as const;
export type RegistrySource = (typeof REGISTRY_SOURCES)[number];

/**
 * unchecked: never read. live: the last read answered. dead: the last read found no
 * board (404). pruned: no board on `prune_after` separate days in a row; a pruned
 * entry is kept but no longer read.
 */
export const BOARD_STATUSES = ["unchecked", "live", "dead", "pruned"] as const;
export type BoardStatus = (typeof BOARD_STATUSES)[number];

export interface SeedList {
  source: RegistrySource;
  entries: BoardRef[];
  /** Entries that name no board an adapter can read, with the reason. */
  rejected: { entry: string; reason: string }[];
}

export class RegistryError extends Error {}

const LEVER_EU = /^https:\/\/jobs\.eu\.lever\.co\/([^/?#]+)/i;

/** The ats-scrapers CSV for each board system (d.vinci has none). */
const ATS_SCRAPERS_FILES: Partial<Record<BoardSystem, string>> = {
  greenhouse: "greenhouse.csv",
  lever: "lever.csv",
  ashby: "ashby.csv",
  smartrecruiters: "smartrecruiters.csv",
  workday: "workday.csv",
  personio: "personio.csv",
  recruitee: "recruitee.csv",
  join: "join_com.csv",
  workable: "workable.csv",
  softgarden: "softgarden.csv",
};

/** Reads the vendored seed lists in `dir`: ats-scrapers/*.csv and work-in-germany/config.yml. */
export function loadSeeds(dir: string): SeedList[] {
  if (!existsSync(dir)) throw new RegistryError(`The registry seed folder ${dir} does not exist.`);
  return [readWorkInGermany(join(dir, "work-in-germany", "config.yml")), readAtsScrapers(join(dir, "ats-scrapers"))];
}

function readAtsScrapers(dir: string): SeedList {
  const list: SeedList = { source: "ats-scrapers", entries: [], rejected: [] };
  for (const [system, file] of Object.entries(ATS_SCRAPERS_FILES) as [BoardSystem, string][]) {
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    const [header = [], ...rows] = parseCsv(readFileSync(path, "utf8"));
    const col = (name: string): number => header.findIndex((h) => h.trim().toLowerCase() === name);
    const [name, slug, url] = [col("name"), col("slug"), col("url")];
    for (const row of rows) {
      if (row.every((cell) => cell.trim() === "")) continue;
      const cell = (i: number): string => (i < 0 ? "" : (row[i] ?? "").trim());
      // Lever's EU boards and Workday sites are named by their URL; a legacy two-column
      // file has the slug in its url column.
      const fromUrl = system === "workday" || (system === "lever" && LEVER_EU.test(cell(url)));
      const raw = fromUrl ? cell(url) : cell(slug) || cell(url);
      const board = canonicalBoard(system, raw);
      if (board === null) {
        list.rejected.push({ entry: `${file}: ${row.join(",")}`, reason: `no ${system} board in "${raw}"` });
      } else {
        list.entries.push({ system, board, company: cell(name) || null });
      }
    }
  }
  return list;
}

function readWorkInGermany(path: string): SeedList {
  const list: SeedList = { source: "work-in-germany", entries: [], rejected: [] };
  if (!existsSync(path)) return list;
  const doc = parse(readFileSync(path, "utf8")) as Record<string, unknown> | null;
  // Each section names the board under its own key.
  const sections: [BoardSystem, (e: Record<string, unknown>) => string][] = [
    ["greenhouse", (e) => str(e["board"])],
    ["lever", (e) => str(e["company"])],
    ["personio", (e) => str(e["slug"])],
    ["smartrecruiters", (e) => str(e["company_id"])],
    ["workday", (e) => `${str(e["base_url"]).replace(/\/+$/, "")}/${str(e["site"])}`],
  ];
  for (const [system, boardOf] of sections) {
    const entries = doc?.[system];
    if (!Array.isArray(entries)) continue;
    for (const entry of entries as unknown[]) {
      const e = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
      const raw = boardOf(e);
      const board = canonicalBoard(system, raw);
      if (board === null) {
        list.rejected.push({ entry: `${system}: ${str(e["name"]) || raw}`, reason: `no ${system} board in "${raw}"` });
      } else {
        list.entries.push({ system, board, company: str(e["name"]) || null });
      }
    }
  }
  return list;
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * Reads the companies the user adds by hand: the company settings, or a companies.yml at a path (a
 * missing file is an empty list). An entry naming no board its adapter can read stops the tool with an error.
 */
export function loadManual(source: SettingsReader): SeedList {
  if (typeof source === "string" && !existsSync(source)) return { source: "manual", entries: [], rejected: [] };
  let read: { doc: unknown; where: string };
  try {
    read = readDocument(source, "companies", "company list");
  } catch (error) {
    throw new RegistryError(`Cannot read the company list ${String(source)}: ${errorMessage(error)}`);
  }
  return { source: "manual", entries: companiesDocument(read.doc, read.where), rejected: [] };
}

/** Whether a board error says the board does not exist (as opposed to a failed read). */
export function isBoardNotFound(error: string | null): boolean {
  return error !== null && /^board not found\b/.test(error);
}
