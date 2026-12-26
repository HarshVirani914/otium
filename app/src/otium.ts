// Gives Otium's own commands and asks its dashboard, for the app. Owns turning a failed start into
// words; knows nothing of windows.

import { execFile } from "node:child_process";
import { join } from "node:path";

import type { AppConfig } from "./config.ts";
import type { Newer } from "./updates.ts";
import type { AutopilotNow } from "./words.ts";

// The first start after an update may build the dashboard.
const LONGEST_MS = 6 * 60_000;
// It may install packages, download Electron and build the app.
const LONGEST_UPDATE_MS = 20 * 60_000;

/** The launcher's own reason among what it printed, else the last lines. */
export function reasonIn(output: string): string {
  const lines = output.split("\n").map((l) => l.trim()).filter(Boolean);
  const said = lines.findIndex((l) => l.startsWith("autopilot: "));
  const reason = said >= 0 ? lines.slice(said, said + 2) : lines.slice(-2);
  return reason.join(" ").replace(/^autopilot: /, "") || "It gave no reason. Try `otium start` in the Terminal.";
}

const give = (config: AppConfig, args: string[], timeout: number): Promise<{ failed: boolean; stdout: string; stderr: string }> =>
  new Promise((resolve) => {
    const env = { ...process.env, PATH: config.path };
    execFile("/bin/bash", [join(config.root, "otium"), ...args], { cwd: config.root, env, timeout, maxBuffer: 8 << 20 }, (error, stdout, stderr) => resolve({ failed: error !== null, stdout, stderr }));
  });

/** Runs `otium start`, `otium stop` or `otium update`; why it failed, or null. */
export async function runOtium(config: AppConfig, command: "start" | "stop" | "update"): Promise<string | null> {
  const { failed, stdout, stderr } = await give(config, [command], command === "update" ? LONGEST_UPDATE_MS : LONGEST_MS);
  if (!failed) return null;
  // An update ends with its own reason, which npm's many lines would bury.
  return command === "update" && stdout.trim() ? (stdout.trim().split("\n").at(-1) as string) : reasonIn(`${stdout}\n${stderr}`);
}

/** Whether a newer Otium is out; `unknown` when that cannot be found out. */
export async function readNewer(config: AppConfig): Promise<Newer> {
  const { stdout } = await give(config, ["update", "--check"], 60_000);
  try {
    return JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as Newer;
  } catch {
    return { kind: "unknown", version: null, changes: [], blocked: null };
  }
}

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
