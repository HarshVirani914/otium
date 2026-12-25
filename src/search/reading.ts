// Search reading by itself while Otium runs: each source when it is due or asked for, into the job
// list, with no agent or model. Owns which source is read next and that one host is asked by one
// read at a time; when a source is due is source-state.ts's, and what a read does to the list job-list.ts's.

import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { transaction } from "../core/db.ts";
import { askedFor, dueAt, forgetAsked, isRead, recordRead } from "../core/source-state.ts";
import { sourceKey } from "../core/sources/list.ts";
import type { Source, SourceRead } from "../core/sources/source.ts";
import { apisFromEnv, boardHost } from "../discovery/adapters.ts";
import { HostLimiter } from "../discovery/limiter.ts";
import { isBoardSystem } from "../jobs/boards.ts";
import { loadSearch } from "../discovery/search.ts";
import { SITES } from "../pacing/config.ts";
import { keptProfile } from "../profile/store.ts";
import { environmentOf } from "../settings/environment.ts";
import { partOff } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";
import { errorMessage } from "../util/error.ts";
import { growCompanies, lookUpIn } from "./companies.ts";
import { matchFound } from "./fits.ts";
import { foundDetail, takeFound } from "./job-list.ts";
import { readContext, sourcesOf, type SearchPlaces } from "./sources.ts";

/** How often the settings are looked at while nothing is due. */
const LOOK_MS = 60_000;

/** The company lists that ship with Otium. */
const SEEDS = join(import.meta.dirname, "..", "..", "registry", "seeds");

export interface Reader {
  /** Starts the reads that are due and can start now. Throws when a setting cannot be read. */
  tick(): void;
  /** Waits for the reads in hand. */
  idle(): Promise<void>;
}

/** Takes one read of a source into the job list. A board read completely takes off what it no longer has. */
export function takeRead(db: DatabaseSync, source: Pick<Source, "system" | "board">, read: SourceRead, at: string): void {
  const complete = read.error === null && read.rejected.length === 0 && isBoardSystem(source.system);
  takeFound(db, { postings: read.postings, complete: complete ? { system: source.system, board: source.board } : null }, at);
}

/** The background reading over a database; a portal is read by an agent, which asks for it itself. */
export function backgroundReader(db: DatabaseSync, places: SearchPlaces, now: () => Date, signal: AbortSignal): Reader {
  const inHand = new Map<string, { host: string; ended: Promise<void> }>();
  // Shared by the reads that overlap, so that a host that puts up a bot wall is left alone by all of them.
  let limiter: HostLimiter | null = null;
  let lookAgainAt = 0;
  const lookUp = lookUpIn(places.env["AUTOPILOT_REGISTRY_SEEDS"] || SEEDS);

  const begin = (source: Source, host: string, context: Parameters<Source["read"]>[0], pruneAfter: number): void => {
    const key = sourceKey(source);
    const keep = (work: (c: Parameters<typeof recordRead>[0]) => void): void => {
      if (!signal.aborted) transaction(db, () => work({ db, who: "pipeline", reason: "read when due", at: now().toISOString() }));
    };
    const ended = source
      .read(context)
      .catch((error: unknown): SourceRead => ({ board: source.board, postings: [], rejected: [], error: errorMessage(error) }))
      .then((read) =>
        keep((c) => {
          takeRead(db, source, read, c.at);
          recordRead(c, key, read.postings.length, read.error, pruneAfter);
        }),
      )
      // Recorded as a failure, or the source would be due again at once.
      .catch((error: unknown) => keep((c) => recordRead(c, key, 0, errorMessage(error), pruneAfter)))
      // Not even the failure could be written: nothing here may end the service, and the next tick tries again.
      .catch((error: unknown) => console.error(`search: ${key}: ${errorMessage(error)}`))
      .finally(() => inHand.delete(key));
    inHand.set(key, { host, ended });
  };

  const tick = (): void => {
    if (signal.aborted) return;
    const at = now();
    const asked = askedFor(db).difference(new Set<string>(SITES));
    if (inHand.size === 0 && asked.size === 0 && at.getTime() < lookAgainAt) return;
    lookAgainAt = at.getTime() + LOOK_MS;
    const profile = keptProfile(db)?.profile;
    if (!profile?.searches.some((s) => s.enabled)) return;
    const settings = Settings.open(places.dataDir);
    try {
      if (partOff(settings, "search")) return;
      const search = loadSearch(settings, profile);
      if (!search.reading.on && asked.size === 0) return;
      if (inHand.size === 0) {
        limiter = null;
        matchFound(db, settings, profile, at);
        transaction(db, () => growCompanies(db, profile.searches, new Set(sourcesOf(db, settings, search).map(sourceKey)), search.reading.mostFound, lookUp, at.toISOString()));
      }
      const apis = apisFromEnv(environmentOf(places, settings));
      const sources = sourcesOf(db, settings, search).map((source) => ({ source, key: sourceKey(source) }));
      const read = sources.filter(({ key }) => isRead(db, key));
      // One that is gone or switched off since it was asked for would be looked for on every tick.
      forgetAsked(db, asked.difference(new Set(read.map((s) => s.key))));
      const due = read
        .flatMap(({ source, key }) => {
          // An empty time comes before every other: what was asked for is read first, then what waited longest.
          const since = asked.has(key) ? "" : dueAt(db, key, source.system, search.reading);
          return since === null || since > at.toISOString() || inHand.has(key) ? [] : [{ source, since, host: boardHost(source.system, source.board, apis) }];
        })
        .sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
      const busy = new Set([...inHand.values()].map((r) => r.host));
      limiter ??= new HostLimiter(search.limits);
      const context = readContext(search, limiter, apis, at, (id) => foundDetail(db, id));
      for (const { source, host } of due) {
        if (inHand.size >= search.parallelBoards) break;
        if (busy.has(host)) continue;
        busy.add(host);
        begin(source, host, context, search.pruneAfter);
      }
      // More is due than could start now, or a read may bring in a company: look again on the next tick.
      if (inHand.size > 0) lookAgainAt = 0;
    } finally {
      settings.close();
    }
  };

  return {
    tick,
    async idle() {
      await Promise.all([...inHand.values()].map((r) => r.ended));
    },
  };
}
