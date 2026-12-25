// Whether the autopilot's services are running, read from the pid files scripts/otium.sh writes
// in runs/services. Reads files only: no port is probed and nothing is started or stopped.

import { uptime } from "node:os";
import { join } from "node:path";

import { seenAt } from "../../app/src/keeper.ts";
import type { Context } from "./context.ts";

/** The services that make up the stack, in the order they are listed. */
const SERVICES = ["pipeline", "browser", "review", "hermes"] as const;

export interface StackState {
  /** Names of the services whose process is alive. */
  running: string[];
  /** The Mac is held awake (caffeinate) while Otium works. */
  awake: boolean;
}

const alive = (pidFile: string): boolean => seenAt(pidFile, new Date(Date.now() - uptime() * 1000)) === "up";

/** Which services run now, and whether the Mac is kept awake. */
export function stackState(ctx: Context): StackState {
  const services = ctx.env["AUTOPILOT_SERVICES_DIR"] ?? join(ctx.root, "runs", "services");
  return {
    running: SERVICES.filter((name) => alive(join(services, `${name}.pid`))),
    awake: alive(join(services, "..", "caffeinate.pid")),
  };
}
