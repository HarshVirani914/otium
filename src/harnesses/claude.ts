// Claude Code as a harness: its prompt run (headless, no tools, no saved session, none of the user's
// hooks, plugins, instructions or MCP servers, which would change what is written), Otium's plugin
// as a local marketplace installed with `claude plugin ...`, and the headless start of a run.

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ABSENT, HEADERS_HELPER, NAME, json, runner, versionOf, writeSkills } from "./plugin-kit.ts";
import type { HarnessDefinition, Target } from "./types.ts";

/** A Claude Code marketplace holding the one plugin; it stays on disk, since the harness refers back to it. */
function buildMarketplace(folder: string, urls: Target["urls"]): void {
  rmSync(folder, { recursive: true, force: true });
  const plugin = join(folder, "plugin");
  mkdirSync(join(folder, ".claude-plugin"), { recursive: true });
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  const about = "Works Otium's job-application runs through its tools.";
  writeFileSync(join(folder, ".claude-plugin", "marketplace.json"), json({ name: NAME, owner: { name: "Otium" }, plugins: [{ name: NAME, source: "./plugin", description: about }] }));
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"), json({ name: NAME, version: versionOf(urls), description: about }));
  writeFileSync(join(plugin, ".mcp.json"), json({ mcpServers: { otium: { type: "http", url: urls.core, headersHelper: HEADERS_HELPER }, browser: { type: "http", url: urls.browser } } }));
  writeSkills(join(plugin, "skills"));
}

const folderOf = (t: { dataDir: string }): string => join(t.dataDir, ".plugins", "claude");

export const claude: HarnessDefinition = {
  id: "claude",
  label: "Claude Code",
  commands: ["claude"],
  keepEnv: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"],
  detect: { configEnv: "CLAUDE_CONFIG_DIR", configDefault: [".claude"], loginFiles: [".credentials.json"], mcpFiles: ["settings.json", "plugins/installed_plugins.json"] },
  prompt: {
    args: (model) => ["-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", ...(model ? ["--model", model] : [])],
    input: "stdin",
    answer: "stdout",
    tools: "none",
    signedOut: /not logged in|please run \/login|invalid api key|authentication_error|401 unauthorized|oauth token (has )?expired/i,
    refused: /usage limit|rate limit|quota|overloaded|not supported|issue with the selected model|model[^\n]*not (found|exist)|\b(400|403|429|529)\b/i,
    signIn: "claude /login",
    // Claude Code prints its failures on stdout, first line.
    failureLine: "first",
    defaultModel: { writer: "sonnet", judge: "haiku", mail: "haiku" },
  },
  plugin: {
    sharesSkills: false,
    present: (_home, dataDir) => existsSync(join(dataDir, ".plugins", "claude", "plugin", ".mcp.json")),
    async install(t) {
      const steps: string[] = [];
      const run = runner(t, steps);
      const folder = folderOf(t);
      buildMarketplace(folder, t.urls);
      // Removing the marketplace takes the earlier install with it, so each install starts clean.
      await run(["plugin", "marketplace", "remove", NAME], ABSENT);
      await run(["plugin", "marketplace", "add", folder]);
      await run(["plugin", "install", `${NAME}@${NAME}`, "--scope", "user"]);
      return { harness: t.harness, folder, steps, notes: ["The plugin reads the pipeline token from your Keychain item otium.pipeline-token each time Claude Code connects; macOS may ask once to allow it.", `A run from the terminal: claude -p "Do a dry run with the otium-run skill." --allowedTools "mcp__plugin_${NAME}_otium,mcp__plugin_${NAME}_browser"`] };
    },
    async remove(t) {
      const steps: string[] = [];
      const folder = folderOf(t);
      await runner(t, steps)(["plugin", "marketplace", "remove", NAME], ABSENT);
      rmSync(folder, { recursive: true, force: true });
      return { harness: t.harness, folder, steps, notes: [] };
    },
    /** Asks Claude Code whether the plugin's server connects. */
    connects: (t) =>
      new Promise((done) => {
        execFile(t.command, ["mcp", "list"], { env: t.env as NodeJS.ProcessEnv, cwd: t.dataDir, timeout: 90_000 }, (error, stdout, stderr) => {
          const line = `${stdout}\n${stderr}`.split("\n").find((l) => l.includes("otium:otium"));
          if (!line) return done({ connects: false, said: error ? error.message.split("\n")[0] ?? "claude mcp list failed" : "Claude Code does not list Otium's server: install the plugin first." });
          done({ connects: line.includes("✔"), said: line.replace(/^.*?\) - /, "").trim() });
        });
      }),
    ownServers(home) {
      const file = join(home, ".claude.json");
      return existsSync(file) ? Object.keys((JSON.parse(readFileSync(file, "utf8")) as { mcpServers?: object }).mcpServers ?? {}) : [];
    },
  },
  run: {
    commandLine: (t, prompt) => [t.command, "-p", prompt, "--permission-mode", "dontAsk", "--allowedTools", `mcp__plugin_${NAME}_otium,mcp__plugin_${NAME}_browser,Skill,Read`],
  },
};
