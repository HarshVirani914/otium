[Reference](../reference.md)

## Getting started

You need a Mac with [Node 26](https://nodejs.org) (`brew install node`) and git. Then:

```bash
git clone https://github.com/HarshVirani914/otium.git
```

```bash
cd otium
```

```bash
./otium init
```

`init` asks its questions in the terminal and sets up everything Otium needs. Run it
again at any time: each step shows what is set and offers to keep it, and
`./otium init <step>` runs one step.

| Step | What it does |
| --- | --- |
| `tools` | Finds what is missing (Google Chrome, Chromium for the PDFs, poppler, age, Hermes Agent, terminal-notifier) and installs it with Homebrew or its installer, when you say yes |
| `data` | Makes your user data directory from [`examples/user-data`](../../examples/user-data), or uses one you have, and points `AUTOPILOT_DATA` at it |
| `you` | Your name, country and city, how employers reach you, and (if you choose) the address, nationality and date of birth some forms ask for |
| `cv` | Starts an AI agent you have (Claude Code, Codex, Gemini CLI, Hermes, OpenCode) that reads your CV and interviews you to write your profile ([`docs/agents/profile-interview.md`](../agents/profile-interview.md)); or you edit the files yourself |
| `search` | What you are looking for: kinds of jobs, titles, and the salary for each kind (optional; an empty one is left for you on the form) |
| `mail` | The mailbox for portal accounts: Gmail, iCloud, Fastmail, Outlook, GMX or any IMAP server with a plus address, Mailflare, or none ([`docs/setup/mail.md`](../setup/mail.md)); signs in to check it |
| `model` | The OpenAI-compatible model endpoint: lists its models to pick from and calls one to check it |
| `passwords` | Makes the vault key and stores your portal password in the vault |
| `nights` | Sends a test notification (so macOS asks to allow them) and offers to have the Mac start Otium at a time and on the days you choose |
| `finish` | Offers `npm link` (so `otium` works anywhere) and the automatic start, then checks everything |

Secrets (the model key, the mailbox password, the vault key) go to the macOS Keychain,
never to a file; the settings go to Otium's settings store (see [Settings](settings.md#settings)). Then:

```bash
otium login        # with the services stopped: sign in to the job boards once
otium start        # start Otium: it reads your job sources by itself
otium open         # the dashboard: jobs, what needs you, and Autopilot
otium doctor       # check the setup again, each problem with its fix
```

`otium help` lists every command; `start`, `stop`, `work` and `status` hand over
to [`scripts/otium.sh`](running.md#running-on-the-mac). The manual setup, step by step, is in
[`docs/setup/prerequisites.md`](../setup/prerequisites.md), and the CV commands work on
their own without any agent:

```bash
AUTOPILOT_DATA=user node src/cv/main.ts fit applications/<a job folder>
```
