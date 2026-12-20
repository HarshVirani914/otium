// Detects the user's agents: which are installed, where their config lives, whether our pieces
// are connected, whether a login is present. It only reads; install.ts adds and removes our
// pieces with each agent's own commands. A login is reported as present or absent, never its contents.

import { readFileSync } from "node:fs";

import { configFolder, findCommand, type Platform } from "./platform.ts";

import { HARNESSES, harnessById } from "../harnesses/index.ts";

/** The agents with no definition of their own: Hermes (its own profile) and Antigravity (installed by its own flow). */
const OTHERS = ["hermes", "antigravity"] as const;

/** Every agent detection knows: the registry's harnesses, then the two with no definition. */
export const DETECTED_KINDS: readonly string[] = [...HARNESSES.map((h) => h.id), ...OTHERS];
export type DetectedKind = string;

/** One agent's knowledge: its command, its config, the file that proves a login. A table row, not code per agent. */
interface AgentEntry {
  label: string;
  command: string;
  /** The environment variable that moves its config folder, and the default under the home folder. */
  configEnv: string | null;
  configDefault: string[];
  /** Files in the config folder whose presence means signed in (contents never read). */
  loginFiles: string[];
  /** Files in the config folder that name our MCP server when it is connected. */
  mcpFiles: string[];
}

const OTHER_TABLE: Record<(typeof OTHERS)[number], AgentEntry> = {
  hermes: { label: "Hermes", command: "hermes", configEnv: "HERMES_HOME", configDefault: [".hermes"], loginFiles: [], mcpFiles: ["profiles/otium/config.yaml"] },
  antigravity: { label: "Antigravity CLI", command: "agy", configEnv: null, configDefault: [".gemini", "config"], loginFiles: [], mcpFiles: ["mcp_config.json"] },
};

/** One agent's row: from its definition when it has one, else from the table above. */
function entryOf(kind: DetectedKind): AgentEntry {
  const harness = harnessById(kind);
  if (harness?.detect) return { label: harness.label, command: harness.commands[0] as string, ...harness.detect };
  return OTHER_TABLE[kind as (typeof OTHERS)[number]];
}

export interface AgentReport {
  kind: DetectedKind;
  label: string;
  installed: { path: string } | null;
  configDir: string | null;
  /** Whether a config of the agent names the pipeline server (our name in a file it owns). */
  connected: { pipeline: boolean };
  /** present: a login file exists; absent: none; unknown: the agent keeps its login elsewhere (an OS store). */
  login: "present" | "absent" | "unknown";
}

/** The marker our MCP entries carry in an agent's config. */
const OUR_SERVER = /(?:job[_-]autopilot|otium)/;

function mentions(p: Platform, file: string): boolean {
  if (!p.exists(file)) return false;
  try {
    return OUR_SERVER.test(readFileSync(file, "utf8"));
  } catch {
    return false;
  }
}

/** Reports every known agent on this platform; unreadable config files count as not connected. */
export function detectAgents(p: Platform): AgentReport[] {
  const sepChar = p.name === "win32" ? "\\" : "/";
  return DETECTED_KINDS.map((kind) => {
    const e = entryOf(kind);
    const found = findCommand(p, e.command);
    const dir = configFolder(p, e.configEnv ? p.env[e.configEnv] : undefined, e.configDefault);
    const inDir = (name: string): string => `${dir}${sepChar}${name.split("/").join(sepChar)}`;
    const dirExists = p.exists(dir);
    const login: AgentReport["login"] = e.loginFiles.length === 0 ? "unknown" : e.loginFiles.some((f) => p.exists(inDir(f))) ? "present" : "absent";
    return {
      kind,
      label: e.label,
      installed: found ? { path: found } : null,
      configDir: dirExists ? dir : null,
      connected: { pipeline: dirExists && e.mcpFiles.some((f) => mentions(p, inDir(f))) },
      login,
    };
  });
}

/** The program name and the label of one agent kind. */
export const commandOf = (kind: DetectedKind): string => entryOf(kind).command;
export const labelOf = (kind: DetectedKind): string => entryOf(kind).label;

/** Whether the command of one agent kind is found (the dashboard's "installed" badge). */
export function isInstalled(p: Platform, kind: DetectedKind, commandOverride?: string): boolean {
  return findCommand(p, commandOverride || entryOf(kind).command) !== null;
}
