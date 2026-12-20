// What the Agents page shows: which harnesses are on this Mac, whether Otium's plugin is in
// each, when each last worked and whether a browser tool of its own competes with Otium's.
// Owns reading that; it changes nothing, installing is each harness's file in src/harnesses
// and a harness's own config is only read, never written.

import { homedir } from "node:os";
import type { DatabaseSync } from "node:sqlite";

import { findCommand, realPlatform } from "../agents/platform.ts";
import { HARNESSES as DEFINED, type HarnessDefinition } from "../harnesses/index.ts";
import { commandVariable, locate } from "../harnesses/locate.ts";
import type { Target } from "../harnesses/types.ts";

/** Hermes has no definition: it is started by the launcher and gets its tools from its own profile. */
const HERMES = "hermes";

const BROWSER_TOOL = /playwright|puppeteer|chrome|browser|selenium/i;

type Env = Record<string, string | undefined>;

export type HarnessRow = {
  /** A harness of the registry, `hermes`, or `custom` once the user has set a program. */
  harness: string;
  label: string;
  /** What Otium can do with it: `prompt` (answer a model role's prompt), `plugin` (install Otium's plugin), `run` (start it headless for a run). */
  capabilities: string[];
  found: boolean;
  command: string | null;
  installable: boolean;
  installed: boolean;
  lastRun: { at: string; kind: string; who: string } | null;
  ownBrowsers: string[];
  note: string;
};

/** The server names a harness's own config holds that look like a browser tool, from files it keeps. */
function ownBrowsers(harness: HarnessDefinition, home: string): string[] {
  try {
    return (harness.plugin?.ownServers?.(home) ?? []).filter((n) => BROWSER_TOOL.test(n) && !/^otium/i.test(n));
  } catch {
    // A config this cannot read is the harness's own business; nothing is claimed about it.
    return [];
  }
}

/** Whether another harness that shares the skills folder still has the plugin. */
export function skillsStillUsed(db: DatabaseSync, removing: string, env: Env, dataDir: string, known: readonly HarnessDefinition[] = DEFINED): boolean {
  const home = env["HOME"] || process.env["HOME"] || homedir();
  return known.some((h) => h.id !== removing && h.plugin?.sharesSkills && installedBy(db, h, home, dataDir));
}

/** Whether the plugin's last event was an install and what it put on disk is still there. */
function installedBy(db: DatabaseSync, harness: HarnessDefinition, home: string, dataDir: string): boolean {
  const last = db.prepare("SELECT kind FROM core_events WHERE subject_kind = 'harness' AND subject_id = ? ORDER BY id DESC LIMIT 1").get(harness.id) as { kind: string } | undefined;
  return last?.kind === "plugin_installed" && (harness.plugin?.present(home, dataDir) ?? false);
}

/** The last command an agent gave, by the client name its events carry. */
function lastRunOf(db: DatabaseSync, id: string): HarnessRow["lastRun"] {
  const words = new RegExp(id, "i");
  const rows = db.prepare("SELECT kind, who, at FROM core_events WHERE who LIKE 'agent:%' AND subject_kind != 'harness' ORDER BY id DESC").all() as { kind: string; who: string; at: string }[];
  return rows.find((r) => words.test(r.who)) ?? null;
}

/** Every harness of the registry, then Hermes and the custom one when set, found or not, with what the plugin and the events say about it. */
export function listHarnesses(db: DatabaseSync, dataDir: string, env: Env, known: readonly HarnessDefinition[] = DEFINED): HarnessRow[] {
  const full: Env = { ...process.env, ...env };
  const home = full["HOME"] || homedir();
  const platform = realPlatform(full, home);
  const rows = known.map((harness): HarnessRow => {
    const found = locate(harness, full);
    const command = "command" in found ? found.command : null;
    return {
      harness: harness.id,
      label: harness.label,
      capabilities: [...(harness.prompt ? ["prompt"] : []), ...(harness.plugin ? ["plugin"] : []), ...(harness.run ? ["run"] : [])],
      found: command !== null,
      command,
      installable: harness.plugin !== undefined,
      installed: installedBy(db, harness, home, dataDir),
      lastRun: lastRunOf(db, harness.id),
      ownBrowsers: ownBrowsers(harness, home),
      note: harness.plugin?.note ?? "",
    };
  });
  const hermes = findCommand(platform, full[commandVariable(HERMES)] || HERMES) ?? null;
  rows.push({ harness: HERMES, label: "Hermes", capabilities: [], found: hermes !== null, command: hermes, installable: false, installed: false, lastRun: lastRunOf(db, HERMES), ownBrowsers: [], note: "Hermes gets Otium's tools and skills from its profile: otium start writes it." });
  const custom = full["AUTOPILOT_CUSTOM_COMMAND"];
  if (custom) {
    const command = findCommand(platform, custom) ?? null;
    rows.push({ harness: "custom", label: "The custom harness", capabilities: ["prompt"], found: command !== null, command, installable: false, installed: false, lastRun: null, ownBrowsers: [], note: "Set from the terminal: harness.custom.command, args and input." });
  }
  return rows;
}

/** Asks the harness whether the plugin connects, when it can be asked; otherwise says it connects when it starts. */
export function harnessConnects(harness: HarnessDefinition, t: Target): Promise<{ connects: boolean | null; said: string }> {
  return harness.plugin?.connects?.(t) ?? Promise.resolve({ connects: null, said: `${harness.label} connects when it starts; there is nothing to ask beforehand.` });
}
