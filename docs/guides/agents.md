# Agents and models

Otium does not need a particular agent. The service owns the work and its state, and an agent only does
the steps that need judgement. So you can keep the agent and model you already use.

A second choice is who writes and who checks your documents. Those models are set on the dashboard's
**CVs** page and can differ from the agent.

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
that comes with Otium. Whether anything is applied to is your switch on the dashboard's **Autopilot**
page: let Autopilot practise first, which stops before every Submit. Its page shows
which agent works on which job.

`otium doctor` has an Agent section that checks, with no model call, that the stack
answers and the agent sees our servers.

## A model on your own machine

Otium can work with a model on your own machine (Ollama, llama.cpp), with no subscription and no quota.
The supported way is Hermes with Otium's model proxy pointed at the local server.

`otium init model` asks for the endpoint's base URL:

- Ollama: `http://localhost:11434/v1`
- llama.cpp: `http://localhost:8080/v1` (`llama-server`; tool calls need `--jinja`, which is
  on by default)

A server on this machine needs no key: init stores the placeholder `local` in the Keychain
and goes on to list the server's models (`/v1/models`) and ping the one you pick.

**Context.** Work in the browser sends whole pages, forms and the runbook, so the model needs a
context of 64k tokens or more. Init and `otium doctor` read what the server runs the
model with and warn when it is smaller:

- Ollama: `num_ctx` is set per model in a Modelfile. Without it Ollama uses its small
  default. Make one: `printf 'FROM qwen3\nPARAMETER num_ctx 65536\n' > Modelfile`, then
  `ollama create qwen3-64k -f Modelfile`, and pick `qwen3-64k` in init.
- llama.cpp: start the server with `-c 65536` (or more).

**Reliability.** Applying needs tool calls that hold up over hundreds of steps. A local
model is not on the verified list (`verified.json`) until the maintainers' acceptance run has
passed with it; you can run the opt-in check on your own at no cost
(`scripts/otium.sh acceptance --live`), and `doctor` says whether your model has passed.

### Other agents on a local model

These are possible but not wired into the dashboard; set them up in the agent itself.

- Claude Code: Ollama and llama.cpp speak the Anthropic Messages API. Set
  `ANTHROPIC_BASE_URL` to the server, `ANTHROPIC_AUTH_TOKEN=ollama` and
  `ANTHROPIC_API_KEY=""`, then pick the model with the model field under Settings, The agents on this Mac.
- Codex: `codex --oss --local-provider ollama`.
- Antigravity CLI: local models are documented only for its Python SDK, not the CLI.

These come from the agents' documentation, not from work we did with one.
