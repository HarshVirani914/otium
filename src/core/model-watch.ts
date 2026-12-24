// The one thing that pauses Autopilot by itself: an unreachable model. The work is paused while the
// model is away and goes on when it answers again. Owns acting on the model's state; finding it
// out is the service's model controller, which is passed in.

import type { DatabaseSync } from "node:sqlite";

import { autopilotOf, isWorking, underWay } from "./autopilot-state.ts";
import { pauseAutopilot, resumeAutopilot } from "./autopilot-switch.ts";
import type { Change } from "./change.ts";
import { transaction } from "./db.ts";
import type { ModelWatch } from "./places.ts";

/** The work of one watching step; the one returned asks the model afresh whenever Autopilot is switched. */
export function watchModel(db: DatabaseSync, model: ModelWatch, now: () => Date): () => Promise<void> {
  let asked: string | null = null;
  return async () => {
    if (!isWorking(db)) {
      asked = null;
      return;
    }
    const { changedAt, paused } = autopilotOf(db);
    if (asked !== `${changedAt}`) {
      asked = `${changedAt}`;
      model.check().catch((error: unknown) => console.error(`the model could not be asked: ${String(error)}`));
    }
    const state = model.state();
    const change = (reason: string): Change => ({ db, who: "pipeline", reason, at: now().toISOString() });
    // With nothing in hand there is nothing that waits, and nothing to tell the user about.
    if (state === "down" && paused === null && underWay(db).length > 0) transaction(db, () => pauseAutopilot(change(`the model is unreachable: ${model.error() ?? "no answer"}`)));
    if (state === "up" && paused !== null) transaction(db, () => resumeAutopilot(change("the model answers again")));
  };
}
