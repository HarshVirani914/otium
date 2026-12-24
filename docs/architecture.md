# Architecture

A short map of Otium: the processes, the stages of a job, and where things live.
The detail is in the [reference](reference.md); the vocabulary is in
[CONTEXT.md](../CONTEXT.md).

## The idea

The pipeline is a server that owns the work. An agent is a worker: it asks for a task and calls the pipeline's
tools, and the pipeline decides what is allowed, records what happened and keeps the state. Any
agent that speaks [MCP](https://modelcontextprotocol.io) can therefore do the work, and a
crash resumes from the saved state instead of starting again.

## Processes

Everything runs on one Mac as plain processes, started by the launcher
([`scripts/otium.sh`](../scripts/otium.sh)), all on `127.0.0.1`.

| Process | What it is |
| --- | --- |
| **pipeline** | The MCP server over HTTP with a bearer token. It holds the state (SQLite), runs the CV and tracker commands, enforces pacing, and serves the model proxy and the browser proxy. |
| **browser** | Playwright MCP driving Google Chrome with a profile of its own. The agent reaches it only through the pipeline's browser proxy. |
| **review UI** | The dashboard and its API (`http://127.0.0.1:6090`): jobs, Autopilot, needs you, profile, settings. |
| **agent** | Hermes Agent by default, or Claude Code, Codex, Antigravity CLI or OpenCode. It holds no secret and has no shell, file or web tool while it works. |
| **launchd** (optional) | The on-demand start and the daily schedule. |

The **browser proxy** redacts secrets from what the agent sees, refuses CAPTCHA elements, uploads only
files from the staging folder, and opens only http(s) pages. Details and the threat model are in
[SECURITY.md](../SECURITY.md).

## The core

The pipeline is [`src/core/`](../src/core), run by the service in
[`src/service/`](../src/service). There are no phases: each job moves on as soon as it can,
and the agent just asks for the next task.

| Part | What it does |
| --- | --- |
| **Commands** | One list, served to agents (`/mcp`), the dashboard (`/api/commands`) and `otium`. |
| **Ledger and events** | One entry per job ever taken on, and an append-only log of every change, in `otium.db`. |
| **Job stages** | Sourced, scored, selected, checked open, tailored, gated, staged, applying, applied, with needs you, retrying, closed and skipped beside them. One table says which moves are allowed. |
| **Orchestrator** | The service's own loop: it reads the sources, takes jobs for Autopilot, checks postings are open, gates and stages, retries failures and pauses while the model is unreachable. |
| **Tasks** | The work only an agent can do (following a posting to its form, tailoring, applying), handed out under a lease. |

## Modules

Search, Tailor and Apply never import each other; what they share is ground below them, and only
Autopilot and the app around it know all three
([ADR 0006](adr/0006-search-tailor-and-apply-work-alone.md)). Which file belongs where, and the
breaks still to be ended, are in [`test/module-boundary.test.ts`](../test/module-boundary.test.ts).

## Where things live

| What | Where |
| --- | --- |
| Your profile, base CVs, answers, documents, ledger | The **user data directory** (`AUTOPILOT_DATA`, default `user/`), never in the repository |
| State of the browser and the boards' limits, proof, logs, staged uploads, the vault | `runs/` (git-ignored) |
| Secrets (model key, mailbox password, vault key) | The macOS Keychain |
| Settings | Otium's settings store, `otium.db` in your data directory ([ADR 0002](adr/0002-settings-in-the-user-database.md)); `autopilot.env` (git-ignored) only for `AUTOPILOT_DATA` and the other folders |
| Runbooks | [`runbooks/`](../runbooks): one YAML per application system |
| Agent skills | [`hermes/skills/`](../hermes/skills): the working and tailoring skills every agent reads |

## Limits on volume

Caps per board over any 24 hours (Otium works at any hour), a random gap between actions on a
board, board stops after a warning or login wall, and rotation across boards. They are
settings; see [pacing in the reference](reference/settings.md#caps-and-pacing).

## Verification

The [acceptance run](acceptance.md) plays the whole way of a job and the user's part after it against a mock
application site and checks every criterion. An agent and model that pass are added to the
[verified list](verified.md).
