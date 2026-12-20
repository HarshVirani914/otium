// Finding a harness's program on this computer. It owns the lookup (the override variable, then the
// names the definition lists, on the PATH and the folders a service's PATH lacks); it starts nothing.

import { homedir } from "node:os";

import { findCommand, realPlatform } from "../agents/platform.ts";
import type { HarnessDefinition } from "./types.ts";

type Env = Record<string, string | undefined>;

/** The environment variable that names a harness's program outright. */
export const commandVariable = (id: string): string => `AUTOPILOT_${id.toUpperCase()}_COMMAND`;

/** Where the program is and the environment to run it in, or the name that was looked for when it is not found. */
export function locate(harness: HarnessDefinition, env: Env): { command: string; env: Env } | { missing: string } {
  const full: Env = { ...process.env, ...env };
  const platform = realPlatform(full, full["HOME"] || homedir());
  const named = full[commandVariable(harness.id)] ? [full[commandVariable(harness.id)] as string] : harness.commands;
  for (const name of named) {
    const command = findCommand(platform, name);
    if (command) return { command, env: full };
  }
  return { missing: named.join(" or ") };
}

/** Variable names that look like a credential. */
const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|_KEY$|^AUTOPILOT_)/i;

/**
 * The environment a harness program is started with: Otium's own and the user's secret-looking
 * variables are left out, so a prompt that makes the program print its environment finds none.
 * Only the harness's own sign-in names (`keepEnv`) pass.
 */
export function cleanEnv(env: Env, keep: readonly string[] = []): Env {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !SECRET_NAME.test(name) || keep.includes(name)));
}
