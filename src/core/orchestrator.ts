// The orchestrator: the pipeline's own loops, which read the sources and move Autopilot and what
// the user asked for on, so that no step waits for an agent to ask for it. They watch the core's
// tables, since work is asked for from any surface, including processes that end at once. Owns
// when work happens; the work is elsewhere.

import type { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

import { errorMessage } from "../util/error.ts";
import { takeJobs } from "./autopilot.ts";
import { transaction } from "./db.ts";
import { watchModel } from "./model-watch.ts";
import { tellNews, type Notify } from "./notices.ts";
import { releaseJobs } from "./release.ts";
import { sweepWhenDue } from "./retention.ts";
import type { Mailbox, ModelWatch, Places } from "./places.ts";
import { backgroundReader } from "../search/reading.ts";
import { documentsWriter } from "../tailoring/made.ts";
import { agentSettings, usesEndpoint, wakeAgent } from "./agent-wake.ts";
import { loopErrors } from "./system-events.ts";
import { expireUnconfirmed, readMailWhenDue } from "./replies.ts";
import { anyOverdue, expireTasks } from "./tasks.ts";

/** Starts the loops; the function returned halts them and waits for the work in hand. Run it in one process only. */
export function orchestrate(db: DatabaseSync, places: Places, now: () => Date, everyMs: number, model?: ModelWatch, mail?: Mailbox, notify?: Notify): () => Promise<void> {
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
  const leases = async (): Promise<void> => {
    const at = now().toISOString();
    if (anyOverdue(db, at)) transaction(db, () => expireTasks({ db, who: "pipeline", reason: "", at }));
  };
  const reader = backgroundReader(db, places, now, halt.signal);
  const ended = Promise.all([
    loop("leases", leases),
    loop("search", async () => reader.tick()),
    loop("documents", documentsWriter(db, places, now, halt.signal)),
    loop("autopilot", takeJobs(db, places, now)),
    loop("release", () => releaseJobs(db, places, now, halt.signal)),
    loop("retention", sweepWhenDue(db, places, now)),
    ...(model ? [loop("model watch", watchModel(db, model, now, () => usesEndpoint(agentSettings(places).harness)))] : []),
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
