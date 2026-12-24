// The orchestrator: the pipeline's own loop that moves the open run and Autopilot on, so that no step waits
// for an agent to ask for it. It watches the core's tables, since a run is started from any
// surface, including processes that end at once. Owns when work runs; the work is elsewhere.

import type { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

import { errorMessage } from "../util/error.ts";
import { takeJobs } from "./autopilot.ts";
import { transaction } from "./db.ts";
import { watchModel, type ModelWatch } from "./model-watch.ts";
import { tellNews, type Notify } from "./notices.ts";
import { releaseJobs } from "./release.ts";
import { sweepWhenDue } from "./retention.ts";
import { latestRun } from "./runs.ts";
import { sourceRun, type SourcingPlaces } from "./sourcing.ts";
import { backgroundReader } from "../search/reading.ts";
import { documentsWriter } from "../tailoring/made.ts";
import { wakeAgent } from "./agent-wake.ts";
import { sourcingState } from "./sourcing-store.ts";
import { summariseWhenEnded } from "./summary.ts";
import { loopErrors } from "./system-events.ts";
import { expireUnconfirmed, readMailWhenDue, type Mailbox } from "./replies.ts";
import { anyOverdue, expireTasks } from "./tasks.ts";

/** Starts the loops; the function returned halts them and waits for the work in hand. Run it in one process only. */
export function orchestrate(db: DatabaseSync, places: SourcingPlaces, now: () => Date, everyMs: number, model?: ModelWatch, mail?: Mailbox, notify?: Notify): () => Promise<void> {
  const halt = new AbortController();
  const failed = loopErrors(db, now);
  const loop = async (name: string, work: () => Promise<void>): Promise<void> => {
    while (!halt.signal.aborted) {
      try {
        await work();
      } catch (error) {
        console.error(`orchestrator: ${name}: ${errorMessage(error)}`);
        failed(name, errorMessage(error));
      }
      await sleep(everyMs, undefined, { signal: halt.signal }).catch(() => undefined);
    }
  };
  const source = async (): Promise<void> => {
    const at = now().toISOString();
    if (anyOverdue(db, at)) transaction(db, () => expireTasks({ db, who: "pipeline", reason: "", at }));
    const run = latestRun(db);
    if (run?.status !== "running") return;
    const state = sourcingState(db, run.id);
    if (state === null || state === "sourcing") await sourceRun(db, places, run.id, now, halt.signal);
  };
  // A run reads its sources itself, and no host is to be asked by both.
  const runReads = (): boolean => {
    const run = latestRun(db);
    return run?.status === "running" && [null, "sourcing"].includes(sourcingState(db, run.id));
  };
  const reader = backgroundReader(db, places, now, halt.signal, runReads);
  // Sourcing runs for as long as its budget, and a job tailored meanwhile does not wait for it.
  const ended = Promise.all([
    loop("sourcing", source),
    loop("search", async () => reader.tick()),
    loop("documents", documentsWriter(db, places, now, halt.signal)),
    loop("autopilot", takeJobs(db, places, now)),
    loop("release", () => releaseJobs(db, places, now, halt.signal)),
    loop("summary", summariseWhenEnded(db, places, now)),
    loop("retention", sweepWhenDue(db, places, now)),
    ...(model ? [loop("model watch", watchModel(db, model, now))] : []),
    ...(mail ? [loop("mail", () => readMailWhenDue(db, places, mail, now))] : []),
    loop("unconfirmed", async () => expireUnconfirmed(db, places, now)),
    ...(notify ? [loop("notices", async () => tellNews(db, notify))] : []),
    ...(places.agent ? [loop("agent wake", wakeAgent(db, places, now, places.agent))] : []),
  ]);
  return async () => {
    halt.abort();
    await ended;
  };
}
