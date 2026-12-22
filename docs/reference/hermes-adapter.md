[Reference](../reference.md)

## Hermes adapter

`scripts/otium.sh up` writes a Hermes profile, `otium`, into the Mac's own
Hermes home (`~/.hermes/profiles/otium`, from `src/hermes/main.ts`; nothing else
there is touched). The user starts the night with `scripts/otium.sh run live` (or from a
chat in Hermes.app in that profile), and the `otium-run` skill
([`hermes/skills/`](../../hermes/skills/otium-run/SKILL.md)) drives the run through the
pipeline tools only, tailoring with up to 8 delegated agents and applying one job at a
time. From a chat it starts a dry run unless the user asks for a live one.

- **Model**: the endpoint through the pipeline's model proxy (the first model of each chain,
  the text model falling back to the vision one, which the proxy maps to the chain's working
  model; 300 s per call); the profile holds no key.
- **Tools**: the pipeline server (its own process over HTTP, with the launcher's bearer
  token) and Playwright MCP through the pipeline's browser proxy, nothing else. Every
  built-in Hermes toolset that drives a browser, the desktop, a terminal, files, code, the
  web, memory or other services is disabled, for delegated agents too; the installer
  refuses a Playwright URL that bypasses the proxy (over HTTP: anything but the proxy on
  the pipeline's host) and a model URL that is not the pipeline's model proxy.
- **Approvals**: nothing is approved by default, every terminal command is denied, and
  a prompt nobody answers is denied after 30 s. Delegated agents auto-approve
  (`subagent_auto_approve: true`, as the spec says) so none stalls on a prompt; the deny
  rule and the disabled toolsets bind them just the same.
- **Skills**: the orchestration skill and the tailoring skill from `hermes/skills/`,
  as read-only copies the launcher makes at every `up` (`runs/hermes-skills/`), so
  Hermes's `skill_manage` cannot change them; edit the originals.

[`docs/hermes.md`](../hermes.md) records each setting and what was verified against
Hermes. `test/hermes-profile.test.ts` checks the profile the installer writes from the
launcher's environment.

### Other agents

Hermes is the default, not a requirement. The pipeline server owns the run, so any agent
with its tools and the browser tools runs the same night, and the dashboard shows it the
same way:

- **The runbook comes from the pipeline.** Its MCP instructions tell every client to call
  `get_runbook` first; `get_runbook` hands out the same skill files Hermes loads, with a
  note on what "delegate" and "load the skill" mean in a harness without Hermes's words.
- **The dashboard names the agent.** Every tool call is noted with the MCP client's own
  name, per run: Tonight shows who is driving and when it last called, History shows it
  per night, and a call from any agent counts as activity, so Apply now never starts a
  second agent next to one that is at work.
- **Start from the dashboard in another agent.** Settings > Agent, mail and model picks
  Hermes, Claude Code or Codex (`agent.kind`, `AUTOPILOT_AGENT`;
  `AUTOPILOT_AGENT_COMMAND` for another command). Start, Resume and Apply now then run that
  CLI headless with only the two MCP servers connected: Claude Code with `--strict-mcp-config`,
  `--permission-mode dontAsk` and only the MCP tools allowed; Antigravity CLI is not started
  headless (it would approve every tool and cannot leave its own file and web tools out;
  install the plugin and start the night from `agy` itself); Codex in a read-only sandbox. The pipeline token reaches
  Claude and Antigravity through a 0600 config file and Codex through its environment, never
  argv; the review UI reads it from the Keychain when it starts such an agent.
  These use your own Claude, Google or OpenAI account, not the model endpoint. The commands were checked
  with stubs (`test/agents.test.ts`); a full night in each CLI has not been run yet.
- **Or from the agent's own app.** Connect the pipeline (`http://127.0.0.1:8930/mcp`,
  header `Authorization: Bearer <token>`) and the browser proxy
  (`http://127.0.0.1:8932/mcp`) to Claude Code, Claude Desktop, Antigravity CLI, Codex, Cursor
  or any MCP client, then ask it to start tonight's dry run. Settings shows the commands.
  The token is kept in the Keychain (`otium.pipeline-token`); a plain
  `up` makes a new one each time.
