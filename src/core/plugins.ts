// Which harness a command means and where it is: the registry lookup behind plugin install, the
// connection check, the schedule and the agent start. Owns the id check and the target; what a
// plugin holds and how a harness is installed into or started lives in each harness's file in
// src/harnesses. The pipeline's token is written nowhere.

import { homedir } from "node:os";
import { resolve } from "node:path";

import { HARNESSES, type HarnessDefinition } from "../harnesses/index.ts";
import { locate } from "../harnesses/locate.ts";
import type { Target } from "../harnesses/types.ts";
import { Refusal } from "./refusal.ts";

export type { Installed, Target } from "../harnesses/types.ts";

type Env = Record<string, string | undefined>;

/** What a command may ask of a harness. */
export type Capability = "plugin" | "run";

/** The ids of the harnesses in `known` that have this capability. */
export const idsWith = (capability: Capability, known: readonly HarnessDefinition[] = HARNESSES): string[] => known.filter((h) => h[capability]).map((h) => h.id);

/**
 * The harness with this id and capability. Refused when there is none, with the ids that fit;
 * `extra` names ids a command accepts that have no definition (Hermes).
 */
export function harnessFor(id: string, capability: Capability, known: readonly HarnessDefinition[], extra: string[] = []): HarnessDefinition {
  const found = known.find((h) => h.id === id && h[capability]);
  if (!found) throw new Refusal(`Unknown harness "${id}". ${capability === "plugin" ? "With a plugin" : "That can be started headless"}: ${[...idsWith(capability, known), ...extra].join(", ")}.`);
  return found;
}

/** Where a harness and the service are, from the environment; refused when the harness is not found. */
export function targetOf(harness: HarnessDefinition, dataDir: string, env: Env): Target {
  const full: Env = { ...process.env, ...env };
  const home = full["HOME"] || homedir();
  const found = locate(harness, full);
  if ("missing" in found) throw new Refusal(`${harness.label} is not found on this computer (looked for ${found.missing}). Install it, then try again.`);
  const pipeline = full["AUTOPILOT_PIPELINE_MCP_URL"] || "http://127.0.0.1:8930/mcp";
  return { harness: harness.id, command: found.command, home, env: full, dataDir: resolve(dataDir), urls: { core: new URL("/mcp", pipeline).href, browser: full["PLAYWRIGHT_MCP_URL"] || "http://127.0.0.1:8932/mcp" } };
}
