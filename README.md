<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/otium/otium-horizontal-on-dark.svg">
    <img alt="Otium" src="docs/brand/otium/otium-horizontal-on-light.svg" width="320">
  </picture>
</p>

<p align="center">
  <b>Otium finds jobs, writes a CV and cover letter for each, and applies for you.</b><br>
  It runs on your own Mac and uses only facts you approved.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green"></a>
  <img alt="Node 26 or newer" src="https://img.shields.io/badge/node-%E2%89%A526-339933">
  <img alt="Platform: macOS" src="https://img.shields.io/badge/platform-macOS-lightgrey">
  <img alt="M8ven Score" src="https://m8ven.ai/badge/mcp/harshvirani914/otium">
</p>

<p align="center">
  <img src="docs/images/dashboard-jobs.jpg" alt="The Jobs page: what Autopilot sent today, the list of jobs, and the open job beside it" width="860"><br>
  <sub>The Jobs page, with fictional data.</sub>
</p>

## What it does

Otium has three parts. Use all of them, or only the ones you want:

- **Search** reads company career pages, the German Bundesagentur für Arbeit and, in a Chrome
  window you signed in to, LinkedIn, XING, StepStone and Indeed. You get one list without duplicates.
- **Tailor** writes a CV and cover letter for a posting from a CV you approved, and checks every
  claim against your profile.
- **Apply** fills in the application form, uploads the documents, and keeps proof that it arrived.

**Autopilot** connects them: it takes the best new jobs through all three, up to a number you set per
day. It is off until you switch it on. What only you can do, such as a CAPTCHA, a login or a question
your facts do not answer, waits for you under **Needs you**.

## Install

You need a Mac with [Node.js 26](https://nodejs.org) or newer, git and Google Chrome. To write and
apply you also need an AI agent, such as Claude Code or
[Hermes Agent](https://github.com/NousResearch/hermes-agent).

```bash
npm create otium
```

This downloads Otium into `./otium` and starts a guided setup, which offers to install what is
missing. Keys and passwords go into the macOS Keychain.

## Try it without sending anything

```bash
otium start     # start Otium
otium open      # open the dashboard
```

On the **Autopilot** page choose **Practise first**. Otium then does everything except press Send, so
you can read each CV and letter it would have sent. When they look right, choose **Send by itself**.

[Get started](docs/get-started.md) walks through all of it, from setup to the first real application.

To have Otium as a Mac app with an icon in the menu bar, run `otium app install`.

## How it works

```text
find ──► score ──► check it is open ──► write CV + letter ──► check the facts ──► apply ──► proof
```

A service on your Mac owns the work: it decides what is next, enforces the limits and remembers where
each job stands, so a crash or restart never sends an application twice. An AI agent does only the
steps that need judgement, one task at a time. [Architecture](docs/architecture.md) explains the parts.

## Safety

- **Only your facts.** Documents are written from a CV you approved. One that fails a check is not sent.
- **You stay in charge of logins.** Otium never solves a CAPTCHA and never types a job board password.
- **The agent is contained.** It gets no terminal, files or open web, and sees the browser through a
  proxy that hides your passwords.
- **Your data stays on your Mac.** It leaves only to the employers you apply to, your mailbox, and the AI
  model you choose, which reads your facts and the postings.
- **Limits.** Each job board has a daily cap, with random pauses between actions.

> [!WARNING]
> Automated applying can break a job board's terms of service and cost you the account there. You are
> responsible for how you use Otium. The boards are read only if you switch them on.

[SECURITY.md](SECURITY.md) has the full trust model and how to report a vulnerability.

## Status

Otium is pre-1.0, runs on macOS only and is used by its author in Germany. Hermes Agent and
Claude Code passed the [full test run](docs/contributing/acceptance.md#verified-agents) in November 2026; Codex,
Antigravity CLI and OpenCode work in tests but have not passed it yet. Watch your first applications
closely.

## Documentation

| I want to | Read |
| --- | --- |
| Set it up and practise | [Get started](docs/get-started.md) |
| Know what each page does | [The dashboard](docs/guides/dashboard.md) |
| Use my own agent or a local model | [Agents and models](docs/guides/agents.md) |
| Fix a problem | [Troubleshooting](docs/guides/troubleshooting.md), [FAQ](docs/guides/faq.md) |
| See everything else | [Documentation](docs/index.md) |

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Credits and licence

Otium builds on the work of others, listed in [CREDITS.md](CREDITS.md). It is released under the
[MIT licence](LICENSE).
