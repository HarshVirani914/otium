# Using Otium from your own agent

Otium does not need a particular agent. The pipeline server owns the work and its
state; any agent that has the pipeline's tools and the browser tools can do it.
So you can keep the agent, model and settings you already use.

## Which way fits

| | Who starts it | Unattended | Models |
| --- | --- | --- | --- |
| Hermes (recommended) | Otium when work waits, or the dashboard | yes | any OpenAI-compatible endpoint (a provider, OpenRouter, Ollama, llama.cpp) |
| Claude Code, Codex | Otium when work waits, or the dashboard, headless | yes, within your plan or credit | your account's |
| Antigravity CLI, OpenCode, Cursor, any MCP client | you, from the agent | no: you are at the keyboard | your own |

Antigravity is not started headless: unattended it would approve every tool, and `agy`
cannot leave its own file and web tools out. Used attended, it asks before it uses them,
as it does for any work.

## Set it up

1. `otium init agents` finds the agents on your machine and installs Otium
   into the ones you pick, using each agent's own commands (so you can see and undo them):
   - Claude Code: a plugin (`claude plugin install otium@otium`), which asks
     for the pipeline token once and keeps it in the OS secure store.
   - Codex: the skills in `~/.agents/skills` and `codex mcp add`; init shows the one line
     for `config.toml` (the token's environment variable) because the command has none.
   - Antigravity: `agy plugin install` of a plugin built just for you; its MCP config holds
     the token because `agy` expands no variables, and the build folder is deleted after.
   - OpenCode: the skills in `~/.agents/skills` (it reads that folder too); init shows the
     `mcp` entry for your `opencode.json` with the token as `{env:AUTOPILOT_PIPELINE_TOKEN}`,
     because OpenCode versions lay that file out differently.
   - Any other agent: connect the pipeline (`http://127.0.0.1:8930/mcp`, header
     `Authorization: Bearer <token>`) and the browser proxy (`http://127.0.0.1:8932/mcp`)
     with its own MCP settings. The token is in your Keychain (`security find-generic-password -a "$USER" -s otium.pipeline-token -w`) with the
     on-demand start installed.
2. `otium start` starts the services (or install the on-demand start once).

## Work from your agent

Open your agent and say: **"Work on what waits in Otium."** It reads how from the `otium-run` skill
that comes with Otium. Whether anything is applied to is your switch on the dashboard's **Today**
page: let Autopilot practise first, which stops before every Submit. The Agents page and Today show
which agent works on which job.

`otium doctor` has an Agent section that checks, with no model call, that the stack
answers and the agent sees our servers.
