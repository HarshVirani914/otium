// The Easy Apply an agent has in hand, for the browser guard: LinkedIn pages may be acted on only
// then, on that posting, with that job's uploads. Owns nothing and reads the core's records; it
// must not import the stages, which would load them before their list.

import type { DatabaseSync } from "node:sqlite";

import { EASY_APPLY } from "../applying/classify-page.ts";
import type { EasyApplyHold } from "../boards/guard.ts";
import { readStaging } from "../documents/stage-files.ts";
import { attemptOf } from "./attempts.ts";
import { routeOf } from "./routes.ts";

/** The held apply task's Easy Apply; null with no such task, one of a run that is not running, or another system. */
export function easyApplyHold(db: DatabaseSync, stagingDir: string): EasyApplyHold | null {
  const held = db
    .prepare("SELECT t.job FROM core_tasks t LEFT JOIN core_runs r ON r.number = t.run WHERE t.state = 'held' AND t.kind = 'apply' AND (t.run IS NULL OR r.status = 'running')")
    .get() as { job: number } | undefined;
  if (!held) return null;
  const jobId = `job-${held.job}`;
  const route = routeOf(db, jobId);
  if (route?.system !== EASY_APPLY) return null;
  const staging = readStaging({ stagingDir }, jobId);
  const uploads = staging ? [...staging.documents.map((d) => d.path), staging.anlagen.path] : [];
  return { postingUrl: route.url, uploads, submitCleared: attemptOf(db, jobId).clearedAt !== null };
}
