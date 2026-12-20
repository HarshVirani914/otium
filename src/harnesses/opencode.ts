// OpenCode as a harness: `opencode run` with the prompt as its message. It has no switch that turns
// tools off, so it can use them, limited only by the empty folder it runs in; it is never given
// `--auto`, which would approve its permission requests, but it is not boxed in either. Not yet
// checked against a live run: the dashboard's test button for a role on OpenCode shows what it
// really prints. Its plugin is the shared skills plus an entry the user adds to their own opencode.json,
// since that file differs between versions. Otium does not start it headless.

import { BROWSER_NAME, NAME, TOKEN_ENV, checkSkillsFree, removeSkills, skillsHome, skillsPresent, writeSkills } from "./plugin-kit.ts";
import type { HarnessDefinition } from "./types.ts";

export const opencode: HarnessDefinition = {
  id: "opencode",
  label: "OpenCode",
  commands: ["opencode"],
  detect: { configEnv: null, configDefault: [".config", "opencode"], loginFiles: [], mcpFiles: ["opencode.json"] },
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
  plugin: {
    sharesSkills: true,
    present: (home) => skillsPresent(home),
    note: "Installing copies the skills; you add Otium's two servers to your opencode.json yourself.",
    async install(t) {
      const steps: string[] = [];
      checkSkillsFree(t);
      const folder = skillsHome(t);
      writeSkills(folder);
      steps.push(`copied the skills to ${folder}`);
      // OpenCode's config differs between its versions and is the user's file, so it is shown, not written.
      const entry = { mcp: { [NAME]: { type: "remote", url: t.urls.core, headers: { Authorization: `Bearer {env:${TOKEN_ENV}}` } }, [BROWSER_NAME]: { type: "remote", url: t.urls.browser } } };
      return { harness: t.harness, folder, steps, notes: [`Add this to ~/.config/opencode/opencode.json and set ${TOKEN_ENV} where OpenCode starts (the Keychain item otium.pipeline-token): ${JSON.stringify(entry)}`] };
    },
    async remove(t, keepSkills) {
      const steps: string[] = [];
      removeSkills(t, steps, keepSkills);
      return { harness: t.harness, folder: skillsHome(t), steps, notes: [`Take the ${NAME} and ${BROWSER_NAME} entries out of your opencode.json.`] };
    },
  },
};
