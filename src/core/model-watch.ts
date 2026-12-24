// The one thing that pauses a run, or Autopilot: an unreachable model. The work is paused while the model is
// away and goes on when it answers again. Owns acting on the model's state; finding it out is
// the service's model controller, which is passed in.

import type { DatabaseSync } from "node:sqlite";

import { autopilotOf, isWorking, underWay } from "./autopilot-state.ts";
import { pauseAutopilot, resumeAutopilot } from "./autopilot-switch.ts";
import { transaction } from "./db.ts";
import { latestRun, pauseRun, unpauseRun } from "./runs.ts";
import type { Change } from "./change.ts";
import { renewTasks } from "./tasks.ts";

/** What the core needs of the model: whether it answers, and a way to ask it now. */
export interface ModelWatch {
  state(): "unknown" | "up" | "down";
  /** Why it is down, or null. */
  error(): string | null;
  /** Asks the model once; what it answers shows in `state`. */
  check(): Promise<void>;
}

/** The work of one watching step; the one returned asks the model afresh whenever a run starts or is resumed and Autopilot is switched. */
export function watchModel(db: DatabaseSync, model: ModelWatch, now: () => Date): () => Promise<void> {
  let asked: string | null = null;
  return async () => {
    const run = latestRun(db);
    const open = run?.status === "running" ? run : null;
    if (!open && !isWorking(db)) {
      asked = null;
      return;
    }
    const since = open ? `${open.id} ${open.updatedAt}` : `autopilot ${autopilotOf(db).changedAt}`;
    if (asked !== since) {
      asked = since;
      model.check().catch((error: unknown) => console.error(`the model could not be asked: ${String(error)}`));
    }
    const state = model.state();
    const change = (reason: string): Change => ({ db, who: "pipeline", reason, at: now().toISOString() });
    const unreachable = (): Change => change(`the model is unreachable: ${model.error() ?? "no answer"}`);
    if (!open) {
      const { paused } = autopilotOf(db);
      // With nothing in hand there is nothing that waits, and nothing to tell the user about.
      if (state === "down" && paused === null && underWay(db).length > 0) transaction(db, () => pauseAutopilot(unreachable()));
      if (state === "up" && paused !== null) transaction(db, () => resumeAutopilot(change("the model answers again")));
      return;
    }
    if (state === "down" && !open.paused) transaction(db, () => pauseRun(unreachable()));
    if (state === "up" && open.paused) {
      transaction(db, () => {
        const c = change("the model answers again");
        // Nobody's lease runs out for a wait the run imposed.
        if (unpauseRun(c)) renewTasks(c, open.id);
      });
    }
  };
}
