[Reference](../reference.md)

## Running on the Mac

Everything runs as plain processes on the Mac, started by the launcher, all on
127.0.0.1 only; there is no Docker:

```bash
scripts/otium.sh up        # start the processes, keep the Mac awake while applications are worked on
scripts/otium.sh work      # start Hermes to work the tasks that wait
scripts/otium.sh status    # which processes run
scripts/otium.sh down      # stop every process; state in runs/ is kept
scripts/otium.sh ensure    # `up` only when the stack is down
scripts/otium.sh on-demand install   # or: let the first Hermes chat start everything (below)
```

| Process | Runs | Secrets |
| --- | --- | --- |
| `pipeline` | the pipeline MCP server over HTTP on 8930 (bearer token), its model proxy on 4100 and browser proxy on 8932; runs the CV commands (`src/cv`) | the model endpoint, Mailflare and vault keys from the Keychain, the pipeline token |
| `browser` | Playwright MCP 0.0.86 on 8931 (selectors match visible elements only, `scripts/playwright-mcp.json`), driving the Mac's Google Chrome with a profile of its own (`runs/browser-profile`); uploads come from `runs/staging` | none |
| `review` | the dashboard on 6090 | none |
| Hermes | the Mac's own Hermes Agent in the `otium` profile | the pipeline token, in the profile's `.env` (0600) |

Pid files and logs are in `runs/services/`; the state database, proof,
logs, staged uploads and the vault are in `runs/`. The launcher reads the model,
Mailflare and vault secrets from the login Keychain (`security find-generic-password`)
and exports them to the pipeline process only; each `up` also generates a random
pipeline token (`AUTOPILOT_PIPELINE_TOKEN`) that only the pipeline and the Hermes profile
get. `AUTOPILOT_DATA` names the user data directory (default `user/` in this repository;
`AUTOPILOT_RESUMES_DIR` is its older name). `AUTOPILOT_DATA` and the other folders can go in `autopilot.env` in
the repository root (gitignored; [`examples/autopilot.env`](../../examples/autopilot.env) shows
the format), which the launcher reads for whatever the environment leaves unset, so an
on-demand start by launchd gets them too.

**The schedule.** `otium set_schedule` (or the Agents page) is the only scheduler. Its launchd job,
`dev.otium.core-run`, runs `otium ensure`. Health reports it, and
warns while the `dev.otium.nightly` job of earlier versions is still installed.

The Mac is kept awake, at any hour, for as long as an application of Autopilot or one asked for by hand
can go on (`up --until HH:MM` holds it longer): the pipeline holds `caffeinate` (`AUTOPILOT_KEEP_AWAKE`,
`src/service/awake.ts`). This works on power only, and does not stop the sleep that closing the lid causes.

### On-demand start (#105)

With `scripts/otium.sh on-demand install` there is nothing to start by hand: launchd
holds the ports Hermes and the browser use (8930, 8932, 4100, 6090, on 127.0.0.1), and
the first connection to one (a Hermes.app chat in the otium profile, the review UI,
a notification's link) starts the stack (`up --on-demand`) in a few
seconds; launchd runs `scripts/on-demand-relay.sh` once per connection, which starts the
stack when it is down, one start at a time, and relays the bytes with `nc` to the
service, which then listens 10000 ports higher. The stack stops itself (`down`) once no
request reached it for `AUTOPILOT_IDLE_DOWN_MINUTES` (default 60; every request touches
`runs/services/activity`), Autopilot is off, no application asked for by hand can go on and no Hermes the launcher started works.
While it is down none of its processes run (it uses about 130 MB while up). The review
UI polls only while its tab is in view, so a tab left open does not keep it up.

- The pipeline token is kept in the Keychain (`otium.pipeline-token`) instead of a fresh
  one per `up`: a Hermes chat reads the profile before the stack it starts is up.
- The pipeline's servers accept their launchd port as their own Host
  (`AUTOPILOT_FRONT_PORTS`); every other Host is still refused.
- Both repositories must be outside `~/Desktop`, `~/Documents` and `~/Downloads`: macOS
  does not let a launchd job read those folders. They live in `~/Code`.
- `scripts/otium.sh down` stops the stack until the next connection;
  `scripts/otium.sh on-demand uninstall` removes the launchd jobs and the token, and
  `up` works as before.

The agent's Chrome does not take the focus from what the user is doing (#106,
`AUTOPILOT_KEEP_FOCUS=1`, set by the launcher): around each agent browser call the browser
proxy notes the app in front (`lsappinfo`), and when Chrome came to the front during the
call (its launch, a tab brought forward) the app the user was in is activated again (`open
-b`). Chrome keeps working behind other windows, since Playwright starts it without
background throttling. When the user was in their own Chrome nothing is done (both Chromes have
one bundle id). Resolve in the review UI still brings the job's tab to the front.

What keeps the agent contained without Docker: Hermes has no terminal, file, code, web or
browser tool of its own (every such toolset is disabled and every approval denied), it
reaches Chrome only through the redacting browser proxy, which uploads only files under
the staging folder (links followed, on every site) and opens only http(s) pages, its
skills are read-only copies, and it never holds the model, Mailflare or vault keys. The
pipeline, the model proxy and the browser proxy refuse any request from a web page (an
`Origin` or cross-site `Sec-Fetch-Site` header, or a Host that is not their own address,
as in DNS rebinding), so no site open in a browser on the Mac can use them. What Docker added and this setup does not have: a network
allowlist for the pipeline and a Chrome that cannot see the Mac's files.

## The Mac app

```bash
otium app install      # build it, put it in Applications and open it
otium app status       # where it is, and whether it is current
otium app uninstall    # remove it; data and services stay
```

`app/` is a small Electron app around the dashboard: its window, a sun in the menu bar with a panel
of its own, notifications and starting at login. The dashboard in a browser works as before.

- **It is built on your Mac**, so macOS opens it without a paid Apple developer signature: Gatekeeper
  checks apps that were downloaded, and this one was not. A ready-made copy sent to someone else would
  be stopped, so everyone runs `otium app install`. The first build downloads Electron. `otium update`
  builds an installed app again when `app/` changed.
- **The services stay their own processes.** Opening the app starts them, or joins those that run.
  They outlive the app: quitting stops them, but asks first when Autopilot is on or an agent is at
  work, and can let them go on. What `otium stop` stopped stays stopped until you start it again.
- **It watches them.** When the pipeline has died it starts everything again, three times in ten
  minutes at most. When only another process has died it says so and leaves the restart to you, as an
  application may be under way.
- **It updates Otium.** It asks GitHub for a new version when it opens and every six hours, and changes
  nothing until you click **Update now** in Settings or the menu of the sun. Then it stops the services, runs
  `otium update`, starts them again whether that worked or not, and opens itself anew when `app/` changed.
  It asks first when an agent is at work on a job, and does not quit half way through.
- **Links** to postings open in your browser; only the dashboard is shown in the app.
- **PDFs** open in Quick Look, the Mac's own viewer, which has a button to open them in Preview. The app
  keeps a copy of each for it, readable only by you, until it quits.
- **Its own state** is only whether the sun is shown, in `~/Library/Application Support/otium-app`.

To work on it: `npm --prefix app ci`, then `npm --prefix app run typecheck`. `app/src/main.ts` holds
what needs Electron; the rest is tested by `test/mac-app.test.ts` and `test/mac-app-install.test.ts`.

## Mock application site

`npm run mock-site` serves Greenhouse-, Workday- and Personio-style application flows
and LinkedIn-, XING-, StepStone- and Indeed-style job-board pages (`/boards/{site}`)
on `http://127.0.0.1:4319` (`MOCK_SITE_PORT`, `MOCK_SITE_HOST`), with a test mailbox at
`/mailbox` and recorded submissions at `/__mock/submissions`. Each runbook rule (upload
order, review versus success page, hidden duplicate Submit, step cap) has a flow that
exercises it. The flows and the inspection API are described in
[`docs/mock-site.md`](../mock-site.md); the acceptance run against it in
[`docs/acceptance.md`](../acceptance.md).

## Acceptance run

`scripts/otium.sh acceptance [--live]` runs Hermes against the mock application site
instead of real postings, on the same inputs every time: processes of their own on other
ports (review on 6091), the mock site and a fake Mailflare, its own Chrome profile and
state, discovery reading the mock site's APIs, a Hermes profile of its own
(`otium-acceptance`), and a scratch copy of the fictional user in
`examples/user-data` under `runs/acceptance`. Your own data is never read and no notification
is sent. With `--live` the user's part follows (solve, answer, hand back) with the
same agent going on. It prints pass or fail per criterion, writes a result record, and when
it passes keeps only that record in `runs/acceptance-results/`; `acceptance clean` removes
that too. See [`docs/acceptance.md`](../acceptance.md).
