// OpenCode as a harness: `opencode run` with the prompt as its message. It has no switch that turns
// tools off, so it can use them, limited only by the empty folder it runs in; it is never given
// `--auto`, which would approve its permission requests, but it is not boxed in either. Its answer is what it prints. Not yet checked against a live run: the
// dashboard's test button for a role on OpenCode shows what it really prints.

import type { HarnessDefinition } from "./types.ts";

export const opencode: HarnessDefinition = {
  id: "opencode",
  label: "OpenCode",
  commands: ["opencode"],
  prompt: {
    args: (model) => ["run", ...(model ? ["--model", model] : [])],
    input: "arg",
    answer: "stdout",
    tools: "open",
    signedOut: /not logged in|opencode auth login|no credentials|unauthorized|invalid api key/i,
    refused: /usage limit|rate limit|quota|overloaded|model[^\n]*not (found|exist)|\b(400|403|429|529)\b/i,
    signIn: "opencode auth login",
    failureLine: "last",
  },
};
