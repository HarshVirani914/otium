// Codex as a harness. It cannot be run without tools, so it gets a read-only sandbox in an empty
// folder, no saved session and none of the user's config or rules; the prompt is on its input and
// the answer is the file it writes, not the progress it prints.

import type { HarnessDefinition } from "./types.ts";

export const codex: HarnessDefinition = {
  id: "codex",
  label: "Codex",
  commands: ["codex"],
  keepEnv: ["OPENAI_API_KEY", "CODEX_API_KEY"],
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
};
