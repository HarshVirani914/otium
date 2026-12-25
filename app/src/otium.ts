// Gives Otium's own commands and asks its dashboard, for the app. Owns turning a failed start into
// words; knows nothing of windows.

import { execFile } from "node:child_process";
import { join } from "node:path";

import type { AppConfig } from "./config.ts";
import type { AutopilotNow } from "./words.ts";

// The first start after an update may build the dashboard.
const LONGEST_MS = 6 * 60_000;

/** The launcher's own reason among what it printed, else the last lines. */
export function reasonIn(output: string): string {
  const lines = output.split("\n").map((l) => l.trim()).filter(Boolean);
  const said = lines.findIndex((l) => l.startsWith("autopilot: "));
  const reason = said >= 0 ? lines.slice(said, said + 2) : lines.slice(-2);
  return reason.join(" ").replace(/^autopilot: /, "") || "It gave no reason. Try `otium start` in the Terminal.";
}

/** Runs `otium start` or `otium stop`; why it failed, or null. */
export const runOtium = (config: AppConfig, command: "start" | "stop"): Promise<string | null> =>
  new Promise((resolve) => {
    const env = { ...process.env, PATH: config.path };
    execFile("/bin/bash", [join(config.root, "otium"), command], { cwd: config.root, env, timeout: LONGEST_MS, maxBuffer: 8 << 20 }, (error, stdout, stderr) =>
      resolve(error ? reasonIn(`${stdout}\n${stderr}`) : null),
    );
  });

/** One command of the dashboard's API. The header says that nobody is looking, so the question alone does not keep an on-demand start up. */
async function ask<T>(config: AppConfig, name: string): Promise<T> {
  const response = await fetch(`${config.dashboard}api/commands/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-otium-watch": "1" },
    body: "{}",
    signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return (await response.json()) as T;
}

/** What Autopilot does and how many jobs wait for the user; null when the dashboard does not answer. */
export async function readNow(config: AppConfig): Promise<{ autopilot: AutopilotNow; waiting: number } | null> {
  try {
    const [autopilot, needs] = await Promise.all([ask<AutopilotNow>(config, "get_autopilot"), ask<{ jobs: unknown[] }>(config, "list_needs_you")]);
    return { autopilot, waiting: needs.jobs.length };
  } catch {
    return null;
  }
}
