// Company boards: the application systems that have them, the one form a board is written in, and
// the board a posting's address points to. Owns recognising a board; which boards are read, and
// reading them, are Search's.

import type { Source } from "./posting.ts";

/** Systems with company boards; the Bundesagentur is a search, not a board. */
export const BOARD_SYSTEMS = [
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "workday",
  "personio",
  "recruitee",
  "join",
  "workable",
  "softgarden",
  "dvinci",
] as const satisfies readonly Source[];
export type BoardSystem = (typeof BOARD_SYSTEMS)[number];

/** A board as a list names it, in the form its adapter reads. */
export interface BoardRef {
  system: BoardSystem;
  board: string;
  company: string | null;
}

/** Whether `system` is a source system that has company boards. */
export function isBoardSystem(system: string): system is BoardSystem {
  return (BOARD_SYSTEMS as readonly string[]).includes(system);
}

const SLUG = /^[^\s/?#]+$/;
const ACCOUNT = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const WORKDAY = /^https:\/\/([a-z0-9-]+\.wd\d+\.myworkdayjobs\.com)\/(?:[a-z]{2}-[A-Z]{2}\/)?([^/?#]+)/i;
const LEVER_EU = /^https:\/\/jobs\.eu\.lever\.co\/([^/?#]+)/i;
const LEVER_US = /^https:\/\/jobs\.lever\.co\/([^/?#]+)/i;

/**
 * The board in the one form the registry keeps for it, or null when it is no board
 * the system's adapter can read: Lever a slug (US) or https://jobs.eu.lever.co/{slug},
 * Workday https://{tenant}.wdN.myworkdayjobs.com/{site}, the systems that give each
 * account a host of its own the account name in lower case, the others a slug.
 */
export function canonicalBoard(system: BoardSystem, board: string): string | null {
  const raw = board.trim();
  switch (system) {
    case "lever": {
      const eu = LEVER_EU.exec(raw);
      if (eu) return `https://jobs.eu.lever.co/${eu[1]}`;
      const us = LEVER_US.exec(raw);
      if (us) return us[1] as string;
      return SLUG.test(raw) && !raw.includes(":") ? raw : null;
    }
    case "workday": {
      const m = WORKDAY.exec(raw);
      return m ? `https://${(m[1] as string).toLowerCase()}/${m[2]}` : null;
    }
    case "personio":
    case "recruitee":
    case "softgarden":
    case "dvinci": {
      const account = raw.toLowerCase();
      return ACCOUNT.test(account) ? account : null;
    }
    case "ashby":
      // Ashby board names may hold spaces ("Hamming AI").
      return /^[^/?#:]+$/.test(raw) ? raw : null;
    default:
      return SLUG.test(raw) && !raw.includes(":") ? raw : null;
  }
}

/** The registry's key for a board: system and board, case ignored. */
export function boardKey(system: BoardSystem, board: string): string {
  return `${system}:${(canonicalBoard(system, board) ?? board.trim()).toLowerCase()}`;
}

/**
 * The board an apply URL points to, when it is the page of a posting on a system
 * discovery can read: Bundesagentur postings name the employer's own page, and a
 * job-board posting links to the company's application system.
 */
export function boardFromUrl(url: string): { system: BoardSystem; board: string } | null {
  if (!URL.canParse(url.trim())) return null;
  const u = new URL(url.trim());
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const path = u.pathname.split("/").filter((s) => s !== "").map(safeDecode);
  const [first = "", second = "", third = ""] = path;
  const ref = (system: BoardSystem, board: string): { system: BoardSystem; board: string } | null => {
    const canonical = board === "" ? null : canonicalBoard(system, board);
    return canonical === null ? null : { system, board: canonical };
  };
  const account = (suffix: string): string | null => {
    if (!host.endsWith(suffix)) return null;
    const label = host.slice(0, -suffix.length);
    return label === "www" || !ACCOUNT.test(label) ? null : label;
  };

  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") {
    if (first === "embed") return ref("greenhouse", u.searchParams.get("for") ?? "");
    return ref("greenhouse", first);
  }
  if (host === "jobs.lever.co") return ref("lever", first);
  if (host === "jobs.eu.lever.co") return first === "" ? null : ref("lever", `https://jobs.eu.lever.co/${first}`);
  if (host === "jobs.ashbyhq.com") return ref("ashby", first);
  if (host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") {
    if (first.toLowerCase() === "oneclick-ui") return second === "company" ? ref("smartrecruiters", third) : null;
    return ref("smartrecruiters", first);
  }
  if (/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(host)) return ref("workday", url.trim());
  if (host === "join.com" || host === "www.join.com") return first === "companies" ? ref("join", second) : null;
  if (host === "apply.workable.com") return first === "j" || first === "api" ? null : ref("workable", first);
  for (const [system, suffix] of [
    ["personio", ".jobs.personio.de"],
    ["personio", ".jobs.personio.com"],
    ["recruitee", ".recruitee.com"],
    ["softgarden", ".career.softgarden.de"],
    ["dvinci", ".dvinci-hr.com"],
  ] as const) {
    const name = account(suffix);
    if (name !== null) return ref(system, name);
  }
  return null;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
