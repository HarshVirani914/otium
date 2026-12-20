[Reference](../reference.md)

## Settings

Every setting Otium has lives in one place, its settings store: the `otium.db` of your user data
directory (the file the tracker uses; why it is there and not in the run's state database is in
[ADR 0002](../adr/0002-settings-in-the-user-database.md)). Nothing is edited in a file. You change a setting in
the dashboard (Settings, a section per topic) or with `otium settings`; the pipeline server, discovery, the
review UI and the launcher read them from the store, and a change to anything but a restart-only setting
applies from the next call.

- **Checked as the pipeline checks.** A value is checked by the same schema the pipeline loads its configuration
  with (for example the four scoring weights must add up to 1, and the longest pause may not be shorter
  than the shortest). A save that would add a problem is refused whole, naming it, and saves nothing; the
  dashboard shows each message beside the setting while you type, and lists what would change (old value
  to new) before you save.
- **Reset and history.** Reset puts a setting back to its default; every change keeps its old value, when it was
  made and by what (`dashboard`, `cli`, `init` or `import`): Settings, Changes, or `otium settings history`.
- **Defaults.** Only what you set is stored, so a new release's default reaches every setting you never touched.
- **Restart.** The settings marked below as needing a restart (the model endpoint and the mailbox) are read when the
  services start; the dashboard says so after the save. Everything else applies from the next call.
- **The first start** imports `search.yml`, `pipeline.yml`, `companies.yml` and `autopilot.env` once, leaves the files as they are, and
  from then on ignores them (a value you had already set stays). `otium settings import [file ...]` reads one again;
  `otium settings export [folder]` writes the four files out for sharing or backup, without a secret. The values
  of `autopilot.env` the store keeps are the model, mailbox and agent ones; `AUTOPILOT_DATA` and the other
  folders stay in `autopilot.env` or the environment, since the store is found through them. A variable already set in the
  environment of a command wins over the stored value for that command.
- **Services get them as environment variables.** `scripts/otium.sh` asks `otium settings env` for the stored
  settings that are environment variables (`AUTOPILOT_AGENT`, `AUTOPILOT_MODEL_API`, `AUTOPILOT_IMAP_HOST`, ...) and
  exports those not already set; the pipeline server and the review UI also fill what is still unset from the store.
- **`otium settings`**: `list [topic]` (a `*` marks what you set), `get KEY`, `set KEY VALUE...` (a list is one
  word per entry or comma-separated; `on`/`off` for a switch; `none` for no limit; JSON for the company boards),
  `reset KEY`, `history [KEY]`, `import`, `export`, `env`.
- **Agents read, never write.** `get_settings` (optionally one `topic` or `key` prefix) returns the settings
  with their defaults and whether you set them. No tool changes a setting: an agent may not raise its own
  caps, change its pacing or model, or touch a secret; those need you, in the dashboard.

### Keys and passwords (the Keychain)

Secrets are not settings and are never in the store, a file or the dashboard's answers. They live in the login
Keychain, written with `security -i` on standard input so they never appear on a command line, and the
dashboard (Settings, Keys and passwords) and `otium secrets status|set ID|delete ID|rotate ID` show only
**stored** or **missing**.

| Id | Keychain item | Notes |
| --- | --- | --- |
| `model-key` | `otium.model` | Typed in. Read when the services start. |
| `imap-password` | `otium.imap` | Typed in (Gmail needs an app password). |
| `mailflare-key` | `otium.mailflare` | Typed in. |
| `vault-key` | `otium.vault` | Made by `scripts/keychain-setup.sh vault`. The vault itself, `runs/vault.age`, stays a file and the key cannot be replaced or deleted from here: the vault would be locked. |
| `pipeline-token` | `otium.pipeline-token` | Made once (`otium secrets ensure`, run by `otium start`; a `runs/services/pipeline.token` of an earlier version is moved in and removed) and exported as `AUTOPILOT_PIPELINE_TOKEN` by the launcher. **Rotate** makes a new one: restart the stack, then the Hermes gateway once, since it keeps the token it first read. |

An agent you connect by hand reads the token once with
`security find-generic-password -a "$USER" -s otium.pipeline-token -w`.

### The settings

Defaults are those of a store with nothing set. Topics are the dashboard's.

### What to look for

| Key | Default | What it does |
| --- | --- | --- |
| `search.titles.en` | (none) | Titles and topics (English). A posting is kept only when its title names one of these. Each entry must start a word; entries of three letters or fewer must be the whole word. |
| `search.titles.de` | (none) | Titles and topics (German). The same for German postings. A German compound needs its own entry. |
| `search.exclusions` | (none) | Excluded words. A posting whose title contains one of these as a whole word is dropped. |

### Places and language

| Key | Default | What it does |
| --- | --- | --- |
| `search.locations.inside` | Germany, Deutschland | Places inside the search area. A posting in one of these places is inside the search area; one tied to another place is dropped. At least one. |
| `search.locations.remote_open_to` | EMEA, Europe, European Union, EU, DACH, ... | Regions a remote job may be open to. A remote role may name one of these and still pass. |
| `search.freshness_days` | 30 | Freshness (days). Postings older than this are dropped; younger ones score from 1 (today) to 0 (the window's end). |
| `search.german.max_level` | native | Highest German level a posting may ask for. A posting asking for more is dropped (only when the requirement was read with confidence of at least 0.7). |

### Job boards

| Key | Default | What it does |
| --- | --- | --- |
| `search.job_boards.sites` | linkedin, xing, stepstone, indeed | Boards the browser reads. Which of linkedin, xing, stepstone, indeed the logged-in browser reads. Each is read under its own caps. |
| `search.job_boards.keywords` | (none) | Searches. What to search for on each board, one search per entry. Empty reads no board. |
| `search.job_boards.location` | Deutschland | Place. Where the boards search. |
| `search.job_boards.posted_within_days` | 7 | Posted within (days). How old a posting may be on the boards. |
| `search.job_boards.searches` | [] | Saved searches. The searches read on each portal: a list of { site, keywords, location, on }. Until set, every search above on every board. Edit them in Settings, under Job sources. |
| `search.route_board_jobs` | false | Follow board jobs to the employer. Selection follows each top board job to its application form first, so only jobs that can be applied to are tailored. |

### Company boards

| Key | Default | What it does |
| --- | --- | --- |
| `search.sources` | (none) | Company boards. The boards read when discovery is not given any: a list of { system, board, company? }. |
| `search.bundesagentur.keywords` | (none) | Bundesagentur searches. What to search for at the Federal Employment Agency. A + or @ is not allowed. |
| `search.bundesagentur.places` | (none) | Bundesagentur places. Each search also runs in each of these places. |
| `search.bundesagentur.radius_km` | none | Bundesagentur radius (km). How far around each place. Empty uses the service's own. |
| `search.bundesagentur.germany_wide` | false | Bundesagentur: all of Germany. Also run each search across Germany. |
| `search.bundesagentur.max_pages` | 2 | Bundesagentur pages per search. Result pages read per search at most. |
| `search.registry.prune_after` | 3 | Prune a board after (days). Separate days a registry board must be not found in a row before it is dropped. |
| `search.registry.validate_limit` | 50 | Boards validated per call. Registry boards validate_registry reads per call when it is given no limit. |
| `companies.companies` | (none) | Companies added by hand. A list of { system, board, company?, note? } read like any registry board. |

### Scoring and selection

| Key | Default | What it does |
| --- | --- | --- |
| `search.batch_size` | 15 | Jobs a run. How many jobs a run selects, tailors and applies to. |
| `search.early_select_score` | none | Choose early at score. A job scoring at least this is selected as soon as it is scored, while discovery still reads. Empty selects only at the end. |
| `search.shares.portals` | 70 | Share of the batch: Job portals. Each kind of source fills its share of the batch with its best jobs first; slots it cannot fill go to the next best jobs. Only the kinds a run reads count. |
| `search.budgets.portals` | none | Budget a run: Job portals. The most fresh postings a run takes from this kind. Empty has no limit. |
| `search.shares.agency` | 20 | Share of the batch: Agentur für Arbeit. Each kind of source fills its share of the batch with its best jobs first; slots it cannot fill go to the next best jobs. Only the kinds a run reads count. |
| `search.budgets.agency` | none | Budget a run: Agentur für Arbeit. The most fresh postings a run takes from this kind. Empty has no limit. |
| `search.shares.company_boards` | 10 | Share of the batch: Company boards. Each kind of source fills its share of the batch with its best jobs first; slots it cannot fill go to the next best jobs. Only the kinds a run reads count. |
| `search.budgets.company_boards` | none | Budget a run: Company boards. The most fresh postings a run takes from this kind. Empty has no limit. |
| `search.scoring.weights.must_haves` | 0.5 | Weight: must-haves. The four weights must add up to 1. |
| `search.scoring.weights.role_type` | 0.25 | Weight: kind of role. The four weights must add up to 1. |
| `search.scoring.weights.freshness` | 0.15 | Weight: freshness. The four weights must add up to 1. |
| `search.scoring.weights.angle` | 0.1 | Weight: angle. The four weights must add up to 1. |
| `search.scoring.role_type.student` | 1 | Score of a student role. What a working-student or internship role scores as the kind of role. |
| `search.scoring.role_type.full_time_after_study` | 0.8 | Score of a full-time role after study |
| `search.scoring.role_type.other` | 0.6 | Score of any other role |
| `search.scoring.must_haves.also_covered` | (none) | Skills your CV covers. Requirements a posting may name that your CV covers beyond the obvious. |
| `search.scoring.must_haves.known_terms` | (none) | Skills you do not have. Requirements that count against a posting when it names them. |
| `search.scoring.angles.full_at` | 6 | Angle matches for a full score |
| `search.scoring.angles.keywords` | {} | Angles. A map from an angle's name to the words that show it. |
| `search.dedupe.title_similarity` | 0.75 | Title similarity for duplicates. Two postings of one company with titles at least this alike are one job. |

### Dealbreakers and match

| Setting | Default | What it does |
|---|---|---|
| `search.dealbreakers.work_permit` | on | Dealbreaker: work permit. Reject a posting tied to a country outside the search area. |
| `search.dealbreakers.location` | on | Dealbreaker: place or relocation. Reject a posting your profile's work mode or willingness to relocate rules out. |
| `search.dealbreakers.german` | on | Dealbreaker: German level. Reject a posting that clearly asks for more German than your highest level. |
| `search.dealbreakers.enrolment` | on | Dealbreaker: enrolment. Reject a student role that would run past the end of your enrolment. |
| `search.dealbreakers.max_hours` | empty | Dealbreaker: most weekly hours. Reject a posting that asks for more hours a week than this. Empty rejects none for its hours. |
| `search.match.apply_from` | 80 | Apply from this match (%). The apply band starts here. The band is shown on the job; a weaker match goes on too unless it is skipped. |
| `search.match.ask_from` | 60 | Ask from this match (%). Below this, a job missing more must-haves than you tolerate is skipped at the gate. |
| `search.match.gap_tolerance` | 2 | Must-haves a job may miss. A job below the ask band missing more must-haves than this is skipped at the gate. |

Outside what you search for (titles, excluded words,
freshness), only a dealbreaker rejects a posting there; a start date rejects nothing.

A tailored job's match is its must-have coverage (a partially covered one counts half), the
kind of role and the angle, weighted by `search.scoring.weights` without freshness. The gate
decides by it and by the checks of what was built:

- Below `ask_from` and missing more must-haves than tolerated: the job is skipped.
- A fit check that says skip ends the job.
- Anything else goes on to staging by itself, whatever its band, unless a check fails (truth
  check, ATS check, a critical new sentence, the writer's letter checks or the judge). A job
  whose check fails waits in Needs you with every reason and is never sent as it is: apply
  yourself and drop it as already applied, or skip it. Nobody approves single applications.

### Discovery limits

| Key | Default | What it does |
| --- | --- | --- |
| `search.discovery_budget_minutes` | 75 | Reading time (minutes). How long a discovery read may take; sources not read by then carry over to the next run. While portals are still being read and fewer postings than `search.batch_size` pass, they get up to three times this. |
| `search.rate_limit.concurrency` | 2 | Requests at once per host |
| `search.rate_limit.requests_per_second` | 2 | Requests a second per host |
| `search.rate_limit.max_attempts` | 3 | Attempts per request |
| `search.rate_limit.base_delay_ms` | 2000 | First retry delay (ms) |
| `search.rate_limit.max_delay_ms` | 30000 | Longest retry delay (ms) |
| `search.rate_limit.timeout_ms` | 30000 | Request timeout (ms) |
| `search.rate_limit.parallel_boards` | 4 | Boards read at once. Boards on different hosts are read at once; boards sharing a host are read in turn. |
| `search.rate_limit.details_max_age_days` | 7 | Reuse a detail for (days). How long a SmartRecruiters or Workday detail is reused before it is read again. |

### A run

| Key | Default | What it does |
| --- | --- | --- |
| `pipeline.max_rounds` | 4 | Search rounds. Discovery rounds a run may have: once applying drains a round, the next reads the boards again. |
| `pipeline.unconfirmed.recheck_minutes` | 30 | Look for an unconfirmed job's mail every (minutes). A job whose Submit was clicked but nothing proves yet: how often the mailbox is read for its confirmation, at most every 30 minutes as for all mail. |
| `pipeline.unconfirmed.window_hours` | 24 | Wait for a confirmation (hours). How long an unconfirmed job waits for its confirmation mail before it goes to you. |
| `pipeline.tracker.follow_up_days` | 14 | Follow up after (days). An application with no reply and no follow-up date asks for one after this many days. |
| `pipeline.timezone` | Europe/Berlin | Time zone. The time zone clock times (a daily start, quiet hours) are read in. |
| `health.mail_quiet_hours` | 168 | Quiet mailbox warning (hours). The health check warns when no mail reached the portal account address, or the reserve, for this long. Mail is only listed, never opened. |
| `health.stuck_hours` | 12 | Stopped run warning (hours). The health check warns when a run has been stopped this long with jobs left between open check and Submit. |

### Caps and pacing

| Key | Default | What it does |
| --- | --- | --- |
| `pipeline.caps.linkedin.views` | 40 | linkedin: job pages. The most job pages on linkedin in any 24 hours. Empty means no cap. |
| `pipeline.caps.linkedin.searches` | 16 | linkedin: search pages. The most search pages on linkedin in any 24 hours. Empty means no cap. |
| `pipeline.caps.linkedin.applications` | 5 | linkedin: applications. The most applications on linkedin in any 24 hours. Empty means no cap. |
| `pipeline.caps.xing.views` | none | xing: job pages. The most job pages on xing in any 24 hours. Empty means no cap. |
| `pipeline.caps.xing.searches` | none | xing: search pages. The most search pages on xing in any 24 hours. Empty means no cap. |
| `pipeline.caps.xing.applications` | 5 | xing: applications. The most applications on xing in any 24 hours. Empty means no cap. |
| `pipeline.caps.stepstone.views` | none | stepstone: job pages. The most job pages on stepstone in any 24 hours. Empty means no cap. |
| `pipeline.caps.stepstone.searches` | none | stepstone: search pages. The most search pages on stepstone in any 24 hours. Empty means no cap. |
| `pipeline.caps.stepstone.applications` | 10 | stepstone: applications. The most applications on stepstone in any 24 hours. Empty means no cap. |
| `pipeline.caps.indeed.views` | none | indeed: job pages. The most job pages on indeed in any 24 hours. Empty means no cap. |
| `pipeline.caps.indeed.searches` | none | indeed: search pages. The most search pages on indeed in any 24 hours. Empty means no cap. |
| `pipeline.caps.indeed.applications` | 10 | indeed: applications. The most applications on indeed in any 24 hours. Empty means no cap. |
| `pipeline.pacing.min_gap_seconds` | 20 | Shortest pause (seconds). After an action on a site the next waits a random gap between the shortest and the longest. |
| `pipeline.pacing.max_gap_seconds` | 60 | Longest pause (seconds). Not less than the shortest. |

### Notifications

| Key | Default | What it does |
| --- | --- | --- |
| `pipeline.notifications.silent` | false | Silent. Nothing notifies you until you turn this off; what happened is told once afterwards. |
| `pipeline.notifications.quiet_hours.enabled` | false | Quiet hours. Stay silent between two clock times every day. |
| `pipeline.notifications.quiet_hours.start` | 23:00 | Quiet hours from. HH:MM in your time zone; the hours may wrap past midnight. |
| `pipeline.notifications.quiet_hours.end` | 08:00 | Quiet hours until. HH:MM; must differ from the start. |

### Portal accounts

| Key | Default | What it does |
| --- | --- | --- |
| `pipeline.accounts.address` | (empty) | Address for portal accounts. In the mailbox the pipeline reads, for example you+jobs@gmail.com. Empty makes no accounts. |
| `pipeline.accounts.reserve` | none | Reserve address. For a portal that blocks the first. Empty has none. |

### Agent

| Key | Default | What it does |
| --- | --- | --- |
| `agent.kind` | hermes | Agent. The agent Start, Resume and Apply now run in. |
| `agent.model` | (empty) | Agent model. For Claude Code or Codex; empty is the agent's own default. |
| `agent.effort` | (empty) | Agent effort. For Claude Code or Codex; empty is the agent's own default. |
| `agent.start` | none | Agent the dashboard starts (`none`, `hermes`, or any harness that can be started headless). Started by the Start buttons, the Waiting for an agent button and the service itself; `none` means you start the agent yourself and the service never does. Read from the settings store on every look, so a change applies at once. |
| `agent.wake_minutes` | 3 | Start the agent after (minutes). While a run is open and not paused, a task an agent could claim now waits, and no agent holds a lease or has called the core for this long, the service starts the `agent.start` agent and records `agent_started` by `pipeline`. It starts with the permissions of the Start button: a live run submits real applications. **`0` turns it off**, as does `agent.start` set to `none`. |
| `agent.cooldown_minutes` | 10 | Wait between starts (minutes), at least 1. After any start or failed start the service waits this long before it tries again; a start that fails (the program is not found, or it exits at once with an error) is recorded as `agent_start_failed`, and after three in a row you are notified. |
| `agent.command` | (empty) | Agent command. The command the agent starts with, when not on the usual path. |

### Model

| Key | Default | What it does |
| --- | --- | --- |
| `model.api` | (empty) | Endpoint. An OpenAI-compatible endpoint. The key is in the Keychain. Needs a restart. |
| `model.models` | (none) | Models. Tried in this order. Needs a restart. |
| `model.vision_models` | (none) | Vision models. Models that read screenshots, tried in this order. Needs a restart. |

### Tailoring

Three **model roles** do Otium's model work. The **writer** writes a CV and cover letter. The **judge**
is the [verifier](pipeline.md#verifier): it checks single claims against their facts, so a small model is
enough. The **mail reader** picks the confirmation mail of an application when more than one could be
it. Each role runs on one backend: a **harness** on this computer (`claude`, `codex` or `opencode`, signed
in with your own subscription, so no API key is needed), `lisa` (the OpenAI-compatible endpoint of
`model.api`, whose key is in the Keychain), `local` (an OpenAI-compatible server on this computer,
`models.local_api`, which needs no key) or `custom` (a program you set from the terminal, below). Defaults: the writer on `claude`, the judge and the mail reader on `lisa`, so the
weekly limit is spent on writing only. A change applies to the next call.

The judge is always on and must not be the writer's own model: a setting that would make them the same
provider and model is refused, and a call that finds them the same fails. A role never moves to
another backend by itself. When LISA or the local server is away (no connection, HTTP 429 or 5xx), the
call waits 15 s, 1 min and 4 min and tries again; if the backend is still away the call fails with
that reason. Other failures (not signed in, request refused, no answer in time, empty answer)
are not retried. Settings, Model has a button that sends each role a short prompt.

A harness is run headless with the prompt on its input, in an empty folder of its own, with no saved
session and without your hooks, plugins, instructions or MCP servers, and without any secret-looking
variable of Otium's or yours in its environment (only its own sign-in variable passes). Claude Code gets no
tools. Codex and OpenCode cannot be run without them, and a job posting is part of what they read, so a role
can use them, or the custom harness, only after you turn on `models.allow_tool_harnesses`; the setting is
checked when you save a role and again at every call. Codex then gets a read-only sandbox; OpenCode only the
empty folder (it is never given its automatic approval, but it is not boxed in); the custom harness is unknown
in this respect. Whatever a harness writes still has to pass the truth checks. The program is looked
for as `AUTOPILOT_<NAME>_COMMAND`, else by its name (`claude`, `codex`, `opencode`). OpenCode's answer is what
it prints; that has not been checked against a live run, so use the test button for it before relying on it.
A call gives up after 10 minutes, the test button after 2.

**Adding a harness** is adding one file, `src/harnesses/<id>.ts`, that says how to start it for one prompt and how
to read its answer and its failures, and one line in `src/harnesses/index.ts`. Nothing else names a harness: the
settings choices, the dashboard test button, the health check and `list_harnesses` build themselves from the list.
For a program that has no such file, use the **custom harness**.

The custom harness is set from the terminal only (it names a program to run; the dashboard and agents cannot
change it): `otium settings set harness.custom.command <program>`, then `harness.custom.args` (a JSON list, with
`{model}` replaced by the role's model name) and `harness.custom.input` (`stdin` or `arg`). The program is started
with exactly those arguments, never through a shell; its output is the answer. It can be chosen for a role only
once its command is set. Each call is recorded as a `model_call` event (role, model, run, job, seconds, ok or why
not, tokens when the backend says them; Claude Code does not); `model_usage` sums them per run and per job.

| Key | Default | What it does |
| --- | --- | --- |
| `tailoring.mode` | rules | CV and cover letter. `rules`: built from your approved library. `writer`: the cover letter and the CV's summary and bullets are written by the writer model from your stories (see [Writer mode](pipeline.md#writer-mode)) and checked against them. What the checks mark is read once more by the writer model; what it cannot pass or fix, and what the judge rejects, waits for you in Needs you. |
| `models.writer` | claude | Writer's backend: `claude`, `codex`, `opencode`, `lisa`, `local` or `custom`. |
| `models.writer_model` | (empty) | Writer's model. Empty means `sonnet` on claude (the harness's own default on the others), the first of `model.models` on lisa, `models.local_model` on local. |
| `models.judge` | lisa | Judge's backend. |
| `models.judge_model` | (empty) | Judge's model. Empty means `haiku` on claude, the first of `model.models` on lisa, `models.local_model` on local. Never the writer's. |
| `models.mail` | lisa | Mail reader's backend. |
| `models.mail_model` | (empty) | Mail reader's model. Empty means `haiku` on claude, the first of `model.models` on lisa, `models.local_model` on local. |
| `models.allow_tool_harnesses` | off | Lets a role use Codex, OpenCode or the custom harness, which can run commands and edit files while they answer. Off, only Claude Code (no tools) can be chosen. |
| `harness.custom.command` | (empty) | The custom harness's program. Terminal only. |
| `harness.custom.args` | `[]` | Its arguments, a JSON list; `{model}` is replaced by the role's model. Terminal only. |
| `harness.custom.input` | stdin | Where the prompt goes: `stdin`, or `arg` as the last argument. Terminal only. |
| `models.local_api` | (empty) | The local model server's OpenAI-compatible address, such as Ollama's `http://localhost:11434/v1`. |
| `models.local_model` | (empty) | The model name the local server is asked for. |

### Mailbox

| Key | Default | What it does |
| --- | --- | --- |
| `mail.provider` | (empty) | Mailbox. Empty chooses IMAP when its host is set, else Mailflare. Needs a restart. |
| `mail.imap_host` | (empty) | IMAP host. The password is in the Keychain. Needs a restart. |
| `mail.imap_user` | (empty) | IMAP user. Needs a restart. |
| `mail.imap_port` | 993 | IMAP port. Needs a restart. |
| `mail.mailflare_url` | (empty) | Mailflare address. The key is in the Keychain. Needs a restart. |

## More settings

Settings that the sections above do not cover. Defaults are in the code that reads them; the file header of each module only points here.

- `AUTOPILOT_CLAUDE_COMMAND`, `AUTOPILOT_CODEX_COMMAND`, `AUTOPILOT_OPENCODE_COMMAND` (defaults `claude`, `codex`, `opencode`): the harness `install_plugin` runs and the Agents page looks for; Hermes is `AUTOPILOT_HERMES_COMMAND`.
- `AUTOPILOT_LAUNCH_AGENTS` (default `~/Library/LaunchAgents`) and `AUTOPILOT_LAUNCHCTL` (default `launchctl`): where a schedule's launchd job is written and what loads it.
- `AUTOPILOT_CHROME_APP` (default: Google Chrome in `/Applications` or `~/Applications`): where the health check looks for the Chrome the browser proxy opens. `PLAYWRIGHT_BROWSERS_PATH`, Playwright's own, is where it looks for the headless shell the CV build prints with.
- `AUTOPILOT_MODEL_TIME_SCALE` (default `1`): runs the controller's clock faster, for tests.
- `AUTOPILOT_LINKEDIN_BOARDS`, `AUTOPILOT_XING_BOARDS`, `AUTOPILOT_STEPSTONE_BOARDS`, `AUTOPILOT_INDEED_BOARDS`: replace a job board's origin in its search pages (the mock site's `/boards/{site}`).
- `AUTOPILOT_MAIL` (`imap`, `mailflare`, `none`): chooses the mailbox when both are set (`src/accounts/mail.ts`).
- `AUTOPILOT_NOVNC_URL` (default: no noVNC link, since Chrome runs on the Mac) and `AUTOPILOT_REVIEW_URL` (default `http://127.0.0.1:6090/`): the links the message carries. While the user holds a tab (review UI Resolve) or after the run was stopped, the browser proxy refuses every call.
- `AUTOPILOT_KEEP_AWAKE=1` (set by the launcher): while the latest run of either pipeline is running, the pipeline server holds `caffeinate` (`src/pipeline/awake.ts`), whatever the hour, and lets go when the run finishes or is stopped. `-w` ties it to the pipeline, so `down` or a crash lets the Mac sleep too. `-s` holds only on AC power.
- `AUTOPILOT_ACTIVITY_FILE`: touched by every request a local server answers (at most every 30 seconds per process), so the stack counts as in use.
- `AUTOPILOT_KEEP_FOCUS=1` (set by the launcher on the Mac): gives the focus back to the app the user was in whenever an agent browser call brought Chrome to the front.
- `AUTOPILOT_TAILOR_GONE_SECONDS` (default `180`): how long selected jobs may wait with nothing drafting before the tailors are taken to be gone.
- `AUTOPILOT_LONG_POLL_SECONDS` (default `45`; `0` answers at once): how long `next_job` and `next_application` hold an empty answer before returning it.
- `AUTOPILOT_GUARD_KEY`: no default. The key of the collection leak check (src/collect/guard.ts). At least 32 characters; in GitHub Actions it is the secret `COLLECTION_GUARD_KEY`, given only to the leak check step. `collect check` and `collect guard` hash personal terms with it and fail without it.
- `PLAYWRIGHT_MCP_URL`: required, no default. Playwright MCP as the pipeline's browser proxy serves it. Refused unless it is `AUTOPILOT_BROWSER_PROXY`, and refused over HTTP unless it is on the pipeline's host.
- `AUTOPILOT_MODEL_URL`: the model base URL in full; used instead of `AUTOPILOT_MODEL_PROXY`.
- `AUTOPILOT_PIPELINE_MCP_URL`: the pipeline server over HTTP, with the bearer token in `AUTOPILOT_PIPELINE_TOKEN`, which must then be set (the launcher's way). The installer refuses without it.
- Hermes adapter: `AUTOPILOT_APP`: default this checkout. Where this repository is installed; the pipeline server and the orchestration skill are there.
- Hermes adapter: `AUTOPILOT_RUN_SKILLS`: default `hermes/skills` in the app. The skills folder with the orchestration and apply skills; the launcher passes a read-only copy, `runs/hermes-skills/run`.
- Review UI: `AUTOPILOT_REVIEW_LISTEN`: default `127.0.0.1:6090`. Where it listens, `host:port`; port 0 picks a free one.
- Review UI: `AUTOPILOT_REVIEW_HOSTS`: further host names it answers to, comma-separated.
- Review UI: `AUTOPILOT_REVIEW_STATIC`: default `web/dist` next to `src/`. The built web app.
- Apply now: `AUTOPILOT_HERMES_COMMAND`: default `hermes`. Started detached by Apply now.
- Apply now: `AUTOPILOT_HERMES_PROFILE`: default `otium`. The Hermes profile Apply now starts it with.
- Apply now: `AUTOPILOT_SERVICES_DIR`: default `runs/services`. Where the pid and log of that process go, as `AUTOPILOT_HERMES_NAME.pid` and `.log`, where `scripts/otium.sh status` and `down` find them.
- Apply now: `AUTOPILOT_HERMES_NAME`: default `hermes`. The launcher's name for the process.
- Apply now (auto-apply check interval in ms): `AUTOPILOT_AUTO_APPLY_MS`: default 15000. How often that is checked.
- Settings: `AUTOPILOT_ENV_FILE`: default `autopilot.env` in the repository. Imported into the settings at the first start, then not read for settings; it still holds `AUTOPILOT_DATA` and the other folders.
- `AUTOPILOT_PIPELINE_TOKEN_KEYCHAIN=1`: set by the launcher on the real stack: the review UI reads the pipeline token from the Keychain when it starts an agent. The acceptance stack gives a file of its constant token (`AUTOPILOT_PIPELINE_TOKEN_FILE`) instead.
- Review UI schedule: `AUTOPILOT_LAUNCHER`: default `scripts/otium.sh`. Writes the daily schedule.
- Review UI schedule: `AUTOPILOT_LAUNCH_AGENTS`: default `~/Library/LaunchAgents`. Where the schedule's launchd job is written.
- `AUTOPILOT_NOTIFY=mac`: the launcher's default. Posts a macOS notification instead, which opens the job in the review UI when clicked.
- `AUTOPILOT_TERMINAL_NOTIFIER`: with `AUTOPILOT_NOTIFY=mac`, names the terminal-notifier command (a name on PATH, or a path).
- `MOCK_SITE_LIST_UNLISTED=1`: list every job-board posting in the search results. The acceptance run sets it (`docs/acceptance.md`).
- `MOCK_SITE_LOCAL_LINKS=1`: point job-board links to a mocked ATS at the mock site's own flows. The acceptance run sets it.
- `MOCK_SITE_ONLY=scenario`: list only the postings the acceptance scenario runs (`src/acceptance/scenario.ts`); the others are still served at their own addresses.
- `MOCK_SITE_URL` (default `http://127.0.0.1:4319`): the mock site's origin, read by the fake Mailflare server.
- `MOCK_MAILFLARE_PORT` (default `4320`), `MOCK_MAILFLARE_HOST` (default `127.0.0.1`): where the fake Mailflare MCP server listens.
- `MOCK_MAILFLARE_KEY` (required): the bearer key the fake Mailflare accepts; the pipeline's `MAILFLARE_MCP_KEY`.
- `MOCK_MAILFLARE_MAILBOXES` (required): comma-separated addresses the key may read.
- `AUTOPILOT_LISA_<name>`: the earlier names of the model settings, from when the author's university model was the only endpoint. Still read when the `AUTOPILOT_MODEL_<name>` one is not set.
- `AUTOPILOT_BOARD_SESSIONS`: default `runs/board-sessions.json`. The login preflight's result; start_run stops the boards it says are signed out.
- `acceptance-check` options (`node src/acceptance/check-main.ts`, run by `scripts/otium.sh acceptance-check`): `--site URL`; `--data DIR` the user data directory the run wrote (default `AUTOPILOT_DATA`, else `runs/acceptance/data`); `--pipeline PATH` the acceptance pipeline.yml, for the LinkedIn cap (default `runs/acceptance/config/pipeline.yml`; the default config's cap when missing); `--review URL` the review UI, for the dashboard criterion (default `http://127.0.0.1:6091`); `--stage night|morning` (default night; morning is after `morning.ts` acted and the agent resumed); `--morning PATH` what morning.ts wrote (default `runs/acceptance/morning.json`); `--result PATH` where to write the result record, the stage's criteria merged into it; `--agent`, `--agent-version`, `--model`, `--effort`, `--commit`, `--started` what the record says ran it; `--keep-dir DIR` a folder the record is also copied to, named by date, agent and model, with the agent's final answer (`--answer FILE`) beside it. Prints one line per criterion; exits 1 when any fails.
- `AUTOPILOT_ACCEPTANCE_DIR` (acceptance pipeline): where `src/acceptance/pipeline.ts` writes the acceptance configs; default `runs/acceptance/config`. It then points `AUTOPILOT_SEARCH`, `AUTOPILOT_PIPELINE` and `AUTOPILOT_COMPANIES` at the files it wrote and starts the pipeline server as usual. The inputs are fixed ones from the repository (the frozen `src/acceptance/fixtures/search.yml` and `examples/user-data/pipeline.yml`); the user's own search.yml and pipeline.yml are never read.
- `launch.ts` usage: `node src/acceptance/launch.ts --agent claude --model opus --effort high --dir <folder> --message <text>`; `--check` only checks the choice. Exit codes: 0 the agent finished, 2 the choice cannot be run, 3 the agent cannot be started unattended (the instructions are printed so the user starts the night in their own agent).
- `morning.ts` usage: `node src/acceptance/morning.ts [--review URL] [--site URL] [--data DIR] [--out PATH]`. Writes its steps to `runs/acceptance/morning.json`; exits 1 when a step failed.
- `HERMES_HOME`: Hermes home directory. Default `~/.hermes`; `otium.sh up` writes the otium profile into `profiles/otium` there.
- `AUTOPILOT_CLOCK`: `HH:MM:SS`. Fixes "now" for the seconds-until-HH:MM calculation in `scripts/otium.sh`, for tests.
- `AUTOPILOT_ACCEPTANCE_KEEP`: set to `1` to keep an acceptance run's scratch state, Chrome profile, service logs and Hermes profile sessions even when the run passed (a failed run keeps them anyway).
