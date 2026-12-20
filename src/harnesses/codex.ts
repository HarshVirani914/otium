// Codex as a harness. As a prompt answerer it cannot be run without tools, so it gets a read-only
// sandbox in an empty folder, no saved session and none of the user's config or rules; the prompt is
// on its input and the answer is the file it writes, not the progress it prints. Its plugin is
// the shared skills plus two MCP servers added with `codex mcp add`; it starts a run headless with `codex exec`.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ABSENT, BROWSER_NAME, NAME, TOKEN_ENV, checkSkillsFree, removeSkills, runner, skillsHome, skillsPresent, writeSkills } from "./plugin-kit.ts";
import type { HarnessDefinition } from "./types.ts";

export const codex: HarnessDefinition = {
  id: "codex",
  label: "Codex",
  commands: ["codex"],
  keepEnv: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  detect: { configEnv: "CODEX_HOME", configDefault: [".codex"], loginFiles: ["auth.json"], mcpFiles: ["config.toml"] },
  prompt: {
    args: (model, file) => ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--output-last-message", file, ...(model ? ["--model", model] : []), "-"],
    input: "stdin",
    answer: "file",
    tools: "sandboxed",
    signedOut: /not logged in|codex login|invalid api key|authentication_error|401 unauthorized|please log in/i,
    refused: /usage limit|rate limit|quota|overloaded|not supported|model[^\n]*not (found|exist)|\b(400|403|429|529)\b/i,
    signIn: "codex login",
    // Codex prints its failures on stderr, last line.
    failureLine: "last",
  },
  plugin: {
    sharesSkills: true,
    present: (home) => skillsPresent(home),
    async install(t) {
      const steps: string[] = [];
      const run = runner(t, steps);
      checkSkillsFree(t);
      const folder = skillsHome(t);
      writeSkills(folder);
      steps.push(`copied the skills to ${folder}`);
      await run(["mcp", "add", NAME, "--url", t.urls.core, "--bearer-token-env-var", TOKEN_ENV]);
      await run(["mcp", "add", BROWSER_NAME, "--url", t.urls.browser]);
      return { harness: t.harness, folder, steps, notes: [`Codex reads the token from ${TOKEN_ENV}. Start it so: ${TOKEN_ENV}="$(security find-generic-password -a "$USER" -s otium.pipeline-token -w)" codex`] };
    },
    async remove(t, keepSkills) {
      const steps: string[] = [];
      const run = runner(t, steps);
      await run(["mcp", "remove", NAME], ABSENT);
      await run(["mcp", "remove", BROWSER_NAME], ABSENT);
      removeSkills(t, steps, keepSkills);
      return { harness: t.harness, folder: skillsHome(t), steps, notes: [] };
    },
    ownServers(home) {
      const file = join(home, ".codex", "config.toml");
      if (!existsSync(file)) return [];
      return [...readFileSync(file, "utf8").matchAll(/^\s*\[mcp_servers\.("?)([^\].\s"]+)\1\]/gm)].map((m) => m[2] as string);
    },
  },
  run: {
    commandLine: (t, prompt) => [t.command, "exec", "--skip-git-repo-check", "--sandbox", "read-only", "-c", 'approval_policy="never"', "-c", `mcp_servers.${NAME}.default_tools_approval_mode="approve"`, "-c", `mcp_servers.${BROWSER_NAME}.default_tools_approval_mode="approve"`, prompt],
  },
};
