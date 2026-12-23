// Whether a Chrome has the agent's browser profile open, told from the lock Chrome leaves in it, so
// that asking opens nothing.

import { readlinkSync } from "node:fs";
import { join } from "node:path";

/** The pid of the Chrome that has `profile` open, or null: Chrome leaves SingletonLock -> host-pid there. */
export function profileInUse(profile: string): number | null {
  try {
    const pid = Number(/-(\d+)$/.exec(readlinkSync(join(profile, "SingletonLock")))?.[1]);
    if (!Number.isInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}
