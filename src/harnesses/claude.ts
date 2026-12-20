// Claude Code as a harness: run headless with the prompt on its input, no tools, no saved session,
// and none of the user's hooks, plugins, instructions or MCP servers, which would change what is written.

import type { HarnessDefinition } from "./types.ts";

export const claude: HarnessDefinition = {
  id: "claude",
  label: "Claude Code",
  commands: ["claude"],
  keepEnv: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"],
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
};
