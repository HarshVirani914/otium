// What the Agents page shows: which harnesses are on this Mac, whether Otium's plugin is in
// each, when each last worked and whether a browser tool of its own competes with Otium's.
// Owns reading that; it changes nothing, installing is plugins.ts and a harness's own config
// is only read, never written.

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { findCommand, realPlatform } from "../agents/platform.ts";
import { HARNESSES as DEFINED, harnessById } from "../harnesses/index.ts";
import { HARNESS_LABELS, type PluginHarness, type Target } from "./plugins.ts";

export const HARNESSES = ["claude", "codex", "opencode", "hermes"] as const;
export type Harness = (typeof HARNESSES)[number];

const LABELS: Record<Harness, string> = { ...HARNESS_LABELS, opencode: "OpenCode", hermes: "Hermes" };
const COMMANDS: Record<Harness, [env: string, name: string]> = {
  claude: ["AUTOPILOT_CLAUDE_COMMAND", "claude"],
  codex: ["AUTOPILOT_CODEX_COMMAND", "codex"],
  opencode: ["AUTOPILOT_OPENCODE_COMMAND", "opencode"],
  hermes: ["AUTOPILOT_HERMES_COMMAND", "hermes"],
};
/** The words an MCP client's own name carries, which is how events say who gave a command. */
const CLIENT_WORDS: Record<Harness, RegExp> = { claude: /claude/i, codex: /codex/i, opencode: /opencode/i, hermes: /hermes/i };
const BROWSER_TOOL = /playwright|puppeteer|chrome|browser|selenium/i;

type Env = Record<string, string | undefined>;

export type HarnessRow = {
  /** One of the built-in harnesses, or `custom` once the user has set a program. */
  harness: string;
  label: string;
  /** What Otium can do with it: `prompt` (answer a model role's prompt), `plugin` (install Otium's plugin). */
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
function ownBrowsers(harness: Harness, home: string): string[] {
  const names: string[] = [];
  try {
    if (harness === "claude") {
      const file = join(home, ".claude.json");
      if (existsSync(file)) names.push(...Object.keys((JSON.parse(readFileSync(file, "utf8")) as { mcpServers?: object }).mcpServers ?? {}));
    } else if (harness === "codex") {
      const file = join(home, ".codex", "config.toml");
      if (existsSync(file)) for (const m of readFileSync(file, "utf8").matchAll(/^\s*\[mcp_servers\.("?)([^\].\s"]+)\1\]/gm)) names.push(m[2] as string);
    }
  } catch {
    // A config this cannot read is the harness's own business; nothing is claimed about it.
  }
  return names.filter((n) => BROWSER_TOOL.test(n) && !/^otium/i.test(n));
}

/** Whether another harness that shares the skills folder still has the plugin. */
export function skillsStillUsed(db: DatabaseSync, removing: PluginHarness, env: Env, dataDir: string): boolean {
  const home = env["HOME"] || process.env["HOME"] || homedir();
  return (["codex", "opencode"] as const).some((h) => h !== removing && installedBy(db, h, home, dataDir));
}

/** Whether the plugin's last event was an install and what it put on disk is still there. */
function installedBy(db: DatabaseSync, harness: PluginHarness, home: string, dataDir: string): boolean {
  const last = db.prepare("SELECT kind FROM core_events WHERE subject_kind = 'harness' AND subject_id = ? ORDER BY id DESC LIMIT 1").get(harness) as { kind: string } | undefined;
  if (last?.kind !== "plugin_installed") return false;
  return existsSync(harness === "claude" ? join(dataDir, ".plugins", "claude", "plugin", ".mcp.json") : join(home, ".agents", "skills", "otium-run", "SKILL.md"));
}

function lastRunOf(db: DatabaseSync, harness: Harness): HarnessRow["lastRun"] {
  const rows = db.prepare("SELECT kind, who, at FROM core_events WHERE who LIKE 'agent:%' AND subject_kind != 'harness' ORDER BY id DESC").all() as { kind: string; who: string; at: string }[];
  return rows.find((r) => CLIENT_WORDS[harness].test(r.who)) ?? null;
}

/** Every harness, found or not, with what the plugin and the events say about it. */
export function listHarnesses(db: DatabaseSync, dataDir: string, env: Env): HarnessRow[] {
  const full: Env = { ...process.env, ...env };
  const home = full["HOME"] || homedir();
  const rows = HARNESSES.map((harness): HarnessRow => {
    const [variable, name] = COMMANDS[harness];
    const command = findCommand(realPlatform(full, home), full[variable] || name) ?? null;
    const installable = harness !== "hermes";
    return {
      harness,
      label: LABELS[harness],
      capabilities: [...(harnessById(harness, DEFINED)?.prompt ? ["prompt"] : []), ...(installable ? ["plugin"] : [])],
      found: command !== null,
      command,
      installable,
      installed: installable ? installedBy(db, harness, home, dataDir) : false,
      lastRun: lastRunOf(db, harness),
      ownBrowsers: ownBrowsers(harness, home),
      note: harness === "hermes" ? "Hermes gets Otium's tools and skills from its profile: otium start writes it." : harness === "opencode" ? "Installing copies the skills; you add Otium's two servers to your opencode.json yourself." : "",
    };
  });
  const custom = full["AUTOPILOT_CUSTOM_COMMAND"];
  if (custom) {
    const command = findCommand(realPlatform(full, home), custom) ?? null;
    rows.push({ harness: "custom", label: "The custom harness", capabilities: ["prompt"], found: command !== null, command, installable: false, installed: false, lastRun: null, ownBrowsers: [], note: "Set from the terminal: harness.custom.command, args and input." });
  }
  return rows;
}

/** Asks Claude Code whether the plugin's server connects; Codex connects only when it starts, so it cannot be asked. */
export function harnessConnects(t: Target): Promise<{ connects: boolean | null; said: string }> {
  if (t.harness !== "claude") return Promise.resolve({ connects: null, said: `${HARNESS_LABELS[t.harness]} connects when it starts; there is nothing to ask beforehand.` });
  return new Promise((done) => {
    execFile(t.command, ["mcp", "list"], { env: t.env as NodeJS.ProcessEnv, cwd: t.dataDir, timeout: 90_000 }, (error, stdout, stderr) => {
      const line = `${stdout}\n${stderr}`.split("\n").find((l) => l.includes("otium:otium"));
      if (!line) return done({ connects: false, said: error ? error.message.split("\n")[0] ?? "claude mcp list failed" : "Claude Code does not list Otium's server: install the plugin first." });
      done({ connects: line.includes("✔"), said: line.replace(/^.*?\) - /, "").trim() });
    });
  });
}

