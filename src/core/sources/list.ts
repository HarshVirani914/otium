// Which sources Search reads itself: the company boards of the settings and the company list, and
// the Agentur für Arbeit searches. Owns that list and its order.

import { boardKey, isBoardSystem, type BoardRef } from "../../discovery/registry.ts";
import type { SearchConfig } from "../../discovery/search.ts";
import { boardSource, type Board } from "./board.ts";
import type { Source } from "./source.ts";

export const sourceKey = (s: { system: Source["system"]; board: string }): string =>
  isBoardSystem(s.system) ? boardKey(s.system, s.board) : `${s.system}:${s.board}`;

/** The sources to read, each once; the first that names a board says how it is read. */
export function listSources(search: SearchConfig, companies: BoardRef[]): Source[] {
  const boards: Board[] = [
    ...search.sources,
    ...companies.map((c) => ({ system: c.system, board: c.board, company: c.company ?? undefined })),
    ...search.bundesagenturSearches.map((board) => ({ system: "bundesagentur" as const, board })),
  ];
  const sources = new Map<string, Source>();
  for (const b of boards) if (!sources.has(sourceKey(b))) sources.set(sourceKey(b), boardSource(b));
  return [...sources.values()];
}
