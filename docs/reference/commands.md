[Reference](../reference.md)

## The core's commands

The pipeline has one command list, and each surface is generated from it, with the same
inputs, results and refusal messages.

| Surface | Commands | Giving one |
|---|---|---|
| Agent tools | `tools/list` on `http://127.0.0.1:8930/mcp` (the pipeline's bearer token; HTTP only) | `tools/call` |
| Dashboard API | `GET /api/commands` | `POST /api/commands/<name>` with the input as a JSON body; a refusal answers 409 |
| Terminal | `otium commands` | `otium <name> --dry-run --reason "..."`; text on a terminal, JSON in a pipe or with `--json`; a refusal on stderr with exit 1 |

### The terminal session

Plain `otium` on a terminal, once the user data directory exists, opens a session: the services,
the newest run, how far its jobs are, which agent works on which, and the jobs that need you,
numbered. In a pipe, or before setup, it prints the first steps instead.

| Typed | Effect |
|---|---|
| `s 1`, `h 1`, `o 1` (or `/skip`, `/back`, `/open`) | Skip, hand back or open the posting of the job listed as 1; a job id works too, and words after it are kept as the reason |
| Enter, `/status` | Draws the screen again |
| `/run dry`, `/run live`, `/stop`, `/resume` | Starts, stops or resumes a run |
| `/start`, `/down`, `/doctor`, `/login`, `/init` | The same as `otium start`, `stop`, `doctor`, `login`, `init` |
| `/<command> [--input value]` | Any command below |
| `/dashboard`, `/help`, `/quit` | Opens the dashboard, lists what can be typed, leaves (the services keep running) |

Tab completes slash commands. While the session is open, a run that changes state, a job that
comes to need you and a submitted application are said above the prompt.

| Command | Input | Effect |
|---|---|---|
| `start_run` | `dry_run`, `reason` | Starts a run, which carries over unfinished jobs and then sources by itself; a stopped run is closed first and its jobs carried over; refused while one is running, or when preflight fails |
| `preflight` | none | The checklist a run must pass before it starts |
| `health` | none | The latest result of every health check, and the newest loop errors and service starts and stops |
| `check_health` | `reason` | Runs the health checks now and records them |
| `model_usage` | `run` (optional) | What the models were asked, summed per run and per job and split by role: calls, failures, seconds, tokens where the backend says them |
| `stop_run` | `run_id`, `reason` | Stops the running run |
| `resume_run` | `run_id`, `reason` | Resumes a stopped run, and tries failed sourcing again; a closed run is never resumed |
| `close_run` | `run_id`, `reason` | Closes a stopped run for good; a job it was applying to goes back to staged, or to unconfirmed if Submit was clicked |
| `get_status` | none | The newest run, how far its sourcing is, and its events |
| `list_postings` | `run_id`, `outcome` | Every posting a run sourced and what became of it, with the reason and the score |
| `list_sources` | | Every source a run may read: its state, when it was last read, what it gave and what failed |
| `set_source` (yours only) | `source`, `on` | Switches a source on or off; switching on also ends a pause |
| `preview_board` (yours only) | `url` | Recognises the application system behind an address and reads the board once; saves nothing |
| `add_board` (yours only) | `url`, `company` | Lists the board so that runs read it; refused when already listed |
| `remove_board` (yours only) | `source` | Takes a listed board out of the settings |
| `list_searches` | | The searches saved per job portal |
| `add_search` (yours only) | `site`, `keywords`, `location` | Saves a search on a portal |
| `set_search`, `remove_search` (yours only) | `search`, `on` | Switches or removes a saved search |
| `open_portal_page` (agents) | `task_id`, `action` | Counts a portal page against its caps and pacing before it is opened |
| `check_portal_listings` (agents) | `task_id`, `cards` | Which of a results page's job pages are worth opening |
| `record_portal_postings` (agents) | `task_id`, `postings` | Takes in postings read on a portal as any source's |
| `report_portal` (agents) | `task_id`, `outcome`, `block`, `reason` | Closes a portal task, read or blocked |
| `set_shares` (yours only) | `preset`, `shares`, `budgets` | Sets the share of the batch and the budget of each kind of source, or takes a country's shares |
| `import_ledger` | `reason` | Takes the history of earlier runs into the ledger |
| `list_ledger` | `job_id` | Every entry of the ledger and where the import stands; with `job_id`, that entry and its events |
| `get_board` | none | The newest run as one picture: what each source gave, the jobs at each stage and who is working on which |
| `list_needs_you` | none | Every job that waits for you, where it stopped and why |
| `list_applications` | none | Every application with its status, contacts, notes, follow-up date, deadline and why it is due |
| `update_application` | `job_id`, `status`, `contacts`, `notes`, `follow_up`, `deadline`, `reason` | Records what happened after applying; only what is given changes. A Skipped role may be set to Applied if it was applied to anyway |
| `read_replies` | `reason` | Asks the service to read the mailbox for replies now |
| `list_replies` | none | The replies read, the application each answers, those to place, and when the mailbox was last read |
| `get_reply` | `reply_id` | Reads one reply's subject and text from the mailbox now (none is stored; cut at 6000 characters) |
| `settle_reply` | `reply_id`, `job_id`, `reason` | You or the agent: places a reply on an application, or on none without `job_id`; the agent reads the mail with `get_reply` first |
| `get_letter` | `job_id` | The paragraphs of a job's cover letter |
| `add_application` | `company`, `role`, `url`, `status`, `reason` | Adds an application you made yourself; refused when the ledger has the role |
| `run_retention` (yours only) | none | Deletes the artefacts that are due, and says which |
| `export_data` | `folder` | Writes the ledger and the events to a folder as JSON and CSV |
| `get_profile` | none | The newest profile: identity, contact, experience, education, skills, availability and form details |
| `draft_base_cvs` | `families` (name, titles; 1 to 6) | Draft one base CV per role family from the profile with the writer role: employers, titles, schools and dates are copied from the profile, a bullet that names no profile entry is dropped. Returns each draft's id, version and how many bullets and skills were dropped. A family drafted again gets its next draft version; the approved one stays in use |
| `list_base_cvs` | none | Every role family with its newest version and status, and the approved version in use (null when none) |
| `get_base_cv` | `id`; `version` or `approved` optional | One base CV: the newest version, a named one, or the approved one in use |
| `edit_base_cv` | `id`, `based_on`; `headline`, `summary`, `titles`, `skills`, `set_bullets`, `remove_bullets`, `add_bullets` optional | Change a base CV; a draft in place, an approved one as a new draft. A bullet added must name a profile entry. The user's, not the agent's |
| `approve_base_cv` | `id`, `version` | Approve a draft so jobs may be tailored from it; the approved version before it is retired. The user's |
| `retire_base_cv` | `id` | Retire the approved version, so no job is tailored from the role family. The user's |
| `save_profile` (yours only) | `profile`, `based_on` | Keeps a new profile as the next version; refused when `based_on` is not the newest version or a field fails its check |
| `import_profile` (yours only) | none | Keeps `profile/profile.json` of your data folder as the first profile; refused once one is kept |
| `export_profile` (yours only) | `folder` | Writes the newest profile as `profile/profile.json` under an absolute folder, by default your data folder; a file it replaces is copied beside it |
| `list_story_cards` | none | The story cards an earlier Otium kept, until the base CVs replace stories (read only) |
| `get_story_card` | `path` | The text of one story card, by its path `stories/<name>.yml` |
| `list_stories` | none | Every story kept as evidence, at its newest version |
| `get_story` | `id`, `version` | One version of a story: its facts, facets and absence list, and every version |
| `list_card_moves` | none | Every story card and whether its move into the evidence store is `not_moved`, `proposed` or `moved` |
| `get_card_move` | `id` | One card's text, the library sentences about it, the proposal waiting for it and why the last one was rejected |
| `propose_story` | `story` | Proposes a story card's structured story for you to decide on; refused when it loses part of the card |
| `approve_story_proposal` (yours only) | `proposal` | Saves a proposed story as its first version |
| `reject_story_proposal` (yours only) | `proposal`, `why` | Turns a proposed story down; the card stays |
| `list_skills` | none | Every skill of the profile with its evidence strength, `backed` or `listed_only`, and the facts that back it |
| `list_story_warnings` | none | Weak evidence: `number_without_source`, `unbacked_skill`, `near_duplicate` (two facts of one story with nearly the same words and the same numbers) and `no_facets` |
| `list_voice_samples` | none | The approved library sentences by language, each once, with the ids that hold it. In `writer` mode up to 8 in the letter's language show the writer your tone; it copies none of them |
| `save_story` (yours only) | `story`, `based_on`, `note` | Approves a story, whole, as its next version |
| `import_stories` (yours only) | `folder` | Seeds an empty database with every `evidence/*.yml` of a folder, by default your data folder; refused once any story is kept |
| `export_stories` (yours only) | `folder` | Writes every story to `evidence/<id>.yml` in a folder, by default your data folder |
| `list_documents` | none | The settings of the documents (the names the employer sees, the order of the merged PDF) and every kept PDF with every version |
| `import_documents` (yours only) | `folder` | Seeds an empty database from a folder of PDFs and the `documents.json` an export wrote beside them; refused once documents are kept |
| `upload_document` (yours only) | `file`, `content`, `path` | Keeps a PDF as the next version: its content as base64, or a path on this computer |
| `get_document`, `restore_document` (yours only) | `file`, `version` | Opens one version, or takes an earlier one into use again |
| `set_document` (yours only) | `file`, `name`, `language`, `role_types` | Changes the name the employer sees for one PDF, the language and the role types that get it |
| `set_built_names` (yours only) | `cv`, `letter`, `merged` | Changes the names of the built CV, the built cover letter and the merged PDF |
| `set_document_order` (yours only) | `order` | Orders the documents in the merged PDF |
| `remove_document` (yours only) | `file` | Stops sending a PDF; its versions are kept |
| `export_documents` (yours only) | `folder` | Writes the kept PDFs and a `documents.json` into a folder, by default `backup/documents` in the data folder, to seed another database from |
| `install_plugin` (yours only) | `harness` (optional) | Installs Otium's plugin into the harness named, or, with none named, into every harness with a plugin that is on this computer, and lists the others as skipped with the reason; see Plugins |
| `remove_plugin` (yours only) | `harness` | Takes that plugin out again; the harness must be named |
| `list_harnesses` (yours only) | none | Claude Code, Codex, OpenCode and Hermes, and the custom harness once set: what each can do (`prompt`, `plugin`), found on this Mac, plugin installed, last command from events, own browser tools |
| `check_harness` (yours only) | `harness` | Asks the harness whether the plugin connects, where it can be asked (Claude Code); the others connect when they start and say so |
| `get_schedule` (yours only) | none | The schedule that starts a harness headless, and how the last start ended with its log |
| `show_tab` (yours only) | `job_id` | Brings the tab left for you on a job to the front of the agent's browser window, or opens the job's posting in a new tab there when it is gone (a tab already on the posting is shown instead); never an address on this machine, nor a posting of a stopped board; works with no agent running, and from a terminal reaches the browser at `AUTOPILOT_BROWSER_UPSTREAM`, default `http://127.0.0.1:8931` |
| `start_agent` (yours only) | `harness`, `dry_run` | Starts a harness that has a run capability headless, or Hermes through the launcher, to work a run now; the dashboard's Start buttons call it after opening the run when an agent is picked. Each started Claude Code or Codex gets a worker id of its own, named in its prompt, and a script of its own (never the schedule's). Refused while an agent was started inside the cooldown or called the core inside the wake window, unless `force` is true |
| `set_schedule` (yours only) | `harness`, `days`, `time`, `dry_run` | Sets that schedule, see Schedule |
| `remove_schedule` (yours only) | none | Removes it |
| `get_job` | `job_id` | One job's record: its ledger entry, where it stands, every stage it passed and its events |
| `skip_job` | `job_id`, `reason` | Passes on a job for good |
| `retry_job` | `job_id`, `reason` | Sends a retrying job on from the stage where it stopped, as if it had never failed |
| `hand_back_job` | `job_id`, `reason` | Gives a job that needed you back, at the stage where it stopped; the reason is your note. Refused for a job whose gate checks failed |
| `list_answers` | none | The answer bank, and the required questions nothing answered with the jobs that wait for each |
| `save_answer` (yours only) | `question`, `answer`, `id` | Adds an answer to the bank, as a new entry or as another wording of `id`; refused when one already answers the question |
| `edit_answer`, `remove_answer` (yours only) | `id`, `answer`, `questions` | Changes or removes an entry |
| `import_answers` (yours only) | `path` | Seeds an empty bank from an `answers.yml` or an `answers.json`; refused once the bank has entries |
| `export_answers` (yours only) | `folder` | Writes `answers.json`, a backup to seed another bank from |
| `drop_job` | `job_id`, `reason`, `cause` | Ends a job for a reason |
| `next_task` | `worker` | Agents only: claims the next task, or returns the one held; `waiting` lists the jobs a job board's stop or cap holds back, and until when |
| `wait` | `seconds` | Agents only: answers after 1 to 60 seconds, for when `next_task` has nothing yet |
| `renew_task` | `task_id`, `worker` | Agents only: renews the lease |
| `open_board_page` | `task_id`, `url`, `worker` | Agents only, on a route or apply task: counts a job board page against the board's cap and pacing before it is opened |
| `record_route` | `task_id`, `outcome`, `detail`, `block`, `worker` | Agents only: says where a board job is applied to: `page`, `found`, `none` or `blocked` |
| `report_board_block` | `task_id`, `block`, `detail`, `worker` | Agents only: a board checked or blocked an application: it is left alone for 24 hours and the job goes to you |
| `record_job_posting` | `task_id`, `front_matter`, `cover_letter`, `worker` | Agents only: writes `job_posting.md` |
| `record_company_brief` | `task_id`, `points`, `worker` | Agents only: keeps what the company's own pages say, each point with its page |
| `run_cv` | `task_id`, `command`, `worker` | Agents only: runs one CV command on the application folder |
| `record_fit` | `task_id`, `judgements`, `verdict`, `reason`, `fix_first`, `worker` | Agents only: writes the fit rows and verdict |
| `build_application` | `task_id`, `worker` | Agents only: `select`, `check-truth`, `build` and `ats-check`, stopping at the first failure |
| `propose_provisional` | `task_id`, `item`, `critical`, `worker` | Agents only: adds a sentence for this application to the library |
| `count_step` | `task_id`, `url`, `worker` | Agents only: counts a page of the application against the runbook's step cap |
| `resolve_questions` | `task_id`, `questions`, `worker` | Agents only: answers screening questions from the answer bank |
| `get_personal_field` | `task_id`, `field`, `reason`, `lang`, `role_type`, `worker` | Agents only: hands out a personal field a form requires (the date of birth is withheld in `next_task`). Records the field and the reason on the job, never the value. A field the profile lacks, or `pipeline.personal.withheld` lists, parks the job as needs you |
| `record_form_value` | `task_id`, `field`, `value`, `required`, `source`, `profile_field`, `lang`, `role_type`, `ref`, `confidence`, `control`, `options`, `worker` | Agents only: records a value written into the form, with where it came from. Code decides what the agent may write: yes/no, number, date and choice answers only from the bank or the profile; free text only for a motivation question, checked like the letter; a checkbox is a consent (processing and talent pool ticked, marketing never, other terms the user's). Where only the user can answer, the job goes to needs you and `needsYou` says why |
| `ready_to_submit` | `task_id`, `worker`, `submit_ref` | Agents only: the one clearance to click Submit, on the control `submit_ref` names |
| `record_submission` | `task_id`, `worker` | Agents only: takes the proof from the confirmation page |
| `report_task` | `task_id`, `outcome`, `reason`, `worker` | Agents only: closes the task: `done`, `failed` (retrying, see Failures), `needs_you` or `closed` (the posting is gone) |

Every input is optional, except `company` and `role` of `add_application`, `job_id` of `update_application`, `job_id` of the job
commands, `reason` of `drop_job`, what a fact or document command works on and what a task command works on. A command that changes
something appends an event for each change to `otium.db`:
who gave it (`dashboard`, `cli` or `agent:<client name>`), what changed, why and when. The
database refuses to edit or delete an event.

### Running it

`scripts/otium.sh run dry` (or `live`), after `up`, starts a run: it has Hermes, in the `otium`
profile, follow the `otium-run` skill (`hermes/skills/otium-run`).

The pipeline service posts its news to your notification channels, under silent mode:
a job that starts to need you, a run that stops (with its
counts) and a model that stops answering, each once, also across a restart.

A run that stops or closes writes `<run>.md` and `<run>.json` into `core` under
`AUTOPILOT_SUMMARY_DIR` (default `runs/summaries`): what was applied with proof, what waits for
you and why, what was set aside or dropped, and the minutes it took.

Retention runs by itself when the pipeline starts, when a run starts and when a job ends, and
with `run_retention` (yours only). A finished job's staged uploads and step screenshots go at
once. Agent logs (`AUTOPILOT_LOGS`, default `runs/logs`), the drafts of skipped and closed jobs
you did not apply to and the unselected postings go after 15 days. Sent CVs and letters, the
confirmation screenshot and page, and the uploads of a job still open are never deleted. Each
sweep that deletes something is logged as an event.

On a company portal that needs an account the applying agent makes it with the
account address (`pipeline.accounts.address`), has the vaulted password typed and reads the
verification link or code, on the job's own site only (`get_account`, `fill_password`,
`account_outcome`, `use_reserve_address`, `get_verification`). No command returns a password.

A job found on a job board or by the Agentur für Arbeit gets a route task before it is
tailored: an agent follows it in the browser to where it is applied to, and the employer's own
description replaces the listing's. Every board page is counted against that board's cap and
pacing (`open_board_page`). With no way to apply the job is dropped (`no_way_to_apply`), and a
job whose application page another job already has is dropped as `duplicate`; both free their
place in the batch. A login wall, a CAPTCHA or any check stops that board for 24 hours and the
job goes to you; following a job also goes to you after 8 recorded pages. A board's own form
and LinkedIn's Easy Apply are applied to with their runbooks, one application task at a time and
not during a portal read, under the board's application cap. On Easy Apply `ready_to_submit`
first reads the review step and is refused unless it shows the job's own CV, and the browser
lets an agent act on that posting and upload that job's files alone.

Every value an agent writes into a form is recorded with its source (`record_form_value`):
bank, profile and rule values are looked up again, and one written by the agent names what it
rests on. A diversity question is answered only by your answer bank or the "Prefer not to say"
rule; a required one the bank lacks waits for you. `get_job` shows the answers and the proof.

What the agent may write is decided in code (`src/answers/kinds.ts`), by the kind of question:
yes/no, number, date and choice-list answers come only from the answer bank or your profile
(a choice must equal one of the page's options); free text may be written only for a
motivation-style question and is checked like a letter (a number, skill, tool or web address your
profile and approved CVs do not back is refused); every other question goes to you. A checkbox
is recorded as a consent with its label: data processing for this application and the talent
pool are ticked, marketing and newsletters never, any other terms go to you. When a question
goes to you, the job is parked as needs you with the question in the reason.

Where no confirmation page comes, a confirmation mail since the Submit click is the proof (strong):
only a mail received after the click, from the employer or its application system (the company's
domain or tenant, the runbook's `mail_from`, or the apply site or one of its parent domains, never a public or shared suffix such as co.uk or github.io), that names the job (its title, or
the company when no other job there was applied to in the last 30 days) can count. One such mail
the classifier reads as a confirmation is taken; between several, a model without tools picks one
and must quote a line that is in it.

A job whose Submit was clicked but that nothing proves becomes **unconfirmed**, not "needs you":
it counts as sent (Submitted in the ledger, never applied to again, kept out of carry-over) and the
pipeline reads the mailbox for its confirmation every `pipeline.unconfirmed.recheck_minutes`, by the
same rules. That mail makes it applied with strong proof. When none comes within
`pipeline.unconfirmed.window_hours` after the click, it goes to you as "Submitted, no confirmation
after 24 h: check your mail or the employer's portal". A confirmation that arrives even later still
records it as applied.

### Preflight

`start_run` first runs preflight, and `preflight` runs the same checks without starting anything.
Each check answers with its name, whether it is required, whether it passed and, when it did not,
what is wrong and what to do.

| Check | Passes when |
|---|---|
| `profile` | the profile has its logistics and skills |
| `tracker` | no `tracker.yml` of an earlier version is left unread |
| `model` | `model.api` and `model.models` are set; the endpoint is not called |
| `pipeline token` | the token is in the Keychain (`otium.pipeline-token`) or handed over in the environment |
| `portal <name>` | for each job board in the settings: `otium login` saw it signed in within the last 48 hours |

A failed required check refuses the run start, with each failure and its fix in the refusal. A
failed portal check refuses nothing: the run starts and lists that portal in `leftOut`. Portal
sessions are read from `AUTOPILOT_BOARD_SESSIONS` (default `runs/board-sessions.json`). Resuming a
run does not run preflight again.

### Health

`start_run` also runs the health checks: what every job depends on outside Otium. Each result is
`ok`, `warn` or `fail`, with what to do when it is not `ok`, and is recorded as a `system_health`
event even when the start is refused. `check_health` runs them on demand; `health` reads the
latest back.

| Check | Required | Looks at |
|---|---|---|
| `cv browser` | yes | Playwright's headless shell, which the CV build prints with, at the revision Playwright expects |
| `proxy chrome` | no | Google Chrome, which the browser proxy opens |
| `mailbox` | yes | the mailbox answers for the portal account address and the reserve; it warns when no mail reached them within `health.mail_quiet_hours`. Mail is only listed, never opened |
| `writer model` | yes | the writer's backend answers: Claude Code is installed, or LISA or the local server answers |
| `judge model` | yes | the same for the judge |
| `mail reader model` | no | the same for the mail reader |
| `agent model` | no | the agent's model answers through the model proxy; while it is away a run pauses |
| `scheduler` | no | at most one of the launchd schedules is installed |
| `stopped run` | no | no run has been stopped longer than `health.stuck_hours` with jobs left between open check and Submit |

A required check that fails refuses the run start, like a failed preflight check. `health` also
lists `loop_error` events (an orchestrator loop that failed, at most one event a minute per loop,
with the failures counted) and `service_started`, `service_stopped` and `service_ended_unseen`
(a start that found no stop before it: a crash or a kill).

### Sourcing and selection

A running run is sourced by the pipeline server itself; no agent asks for it, whichever surface
started the run (the server looks every `AUTOPILOT_CORE_TICK_MS`, default 1000). It first
repeats `import_ledger`, then reads its sources: the company boards in the search settings and
the companies list, the Agentur für Arbeit searches, and every board of the collected set
(`AUTOPILOT_COLLECTED`). A board the set read completely, at most 12 hours earlier, is taken
from it; every other one is read now. The portals are not read yet, and the core keeps no
registry of boards it discovers from postings.

Each posting is checked in turn: one with the same company, title and city as another of the
run is `merged`; a role the ledger has is `known`, with a reason naming the entry; one a hard
filter rejects is `filtered`; the rest are scored. A posting scoring at least
`search.early_select_score` is `selected` at once, while sources are still being read. Sourcing
ends when every source is read, when early selection has filled `search.batch_size`, or after
`search.discovery_budget_minutes`; the best of the scored postings then fill the batch and the
others are `left_out`. Only a selected posting enters the ledger, as a job at the stage
`selected`.

`get_status` shows the sourcing: its state (`sourcing`, `done`, `batch_full`, `out_of_time` or
`failed` with the error), the sources read, those that failed and the postings by outcome.
Stopping the run halts it; resuming goes on with the sources not read yet.

### Tasks and leases

Every selected job gets a tailoring task once its posting is known to be open, also one selected early. `next_task` hands the best-scored
waiting task to an agent, which holds it under a lease of 30 minutes that every command on the
task renews. A holder is the agent, plus `worker` where one agent runs several. A lease that runs out
closes the task and queues a new one for the job, which goes on in the same application folder
with what was recorded. A task command is refused when the task is another holder's, expired,
cancelled or finished, or its run is not running. Skipping, dropping or parking a job cancels its
task, and so does closing the run. Leases do not run out while the run is stopped. While a CV
command runs, other commands on its task are refused, except `renew_task`. A job retried or handed
back while no run is open gets its task when the next run carries it over. The CV commands run `src/cv` (`AUTOPILOT_CV_SCRIPT` names
another script), each stopped after 5 minutes.

### Failures and model outages

A stage that fails (a task reported `failed`, a task that cannot be handed out, the open check,
the gate or staging) parks the job as `retrying` with the cause, and the pipeline server tries it
again after 1, 5 and 15 minutes. The fourth failure at the same stage leaves it parked until you
give `retry_job`. When a preflight check on the documents config, the curated documents or the
profile no longer passes, the job waits for that instead (`waiting for: documents config`), and
every job waiting for it goes on once the check passes. No failure of one job stops the run or
another job. Every park and retry is an event on the job with its cause.

Only an unreachable model pauses a run. The pipeline server asks the model when a run starts or
is resumed, and its model proxy sees every call made through it. While the model is down the run
stays `running` with `paused` saying why, `next_task` hands out nothing, no lease runs out and
a task reported `failed` counts against nothing: its job waits for the model. Sourcing and staging,
which use no model, go on. The run goes on when the model answers again. `run_paused` and
`run_unpaused` are events on the run. A model reached without the proxy is only checked when a run
starts or is resumed.

### The ledger

The ledger keeps one entry per role you have been in touch with, in `otium.db`. A role is the
same by its posting's web address, or by company and role as discovery matches them, so a board
that spells a company differently does not make a second entry.

It is the only list of applications: the dashboard, the core's commands and `otium tracker` read and
write it. The tracker table of earlier versions is moved into it once, when the database opens, and
left in place as a backup; an `applications/tracker.yml` is taken in and renamed
`tracker.yml.imported`.

`import_ledger` reads, from the first pipeline's state database (`AUTOPILOT_STATE_DB`), the jobs a
live run submitted, handed to you or let go without sending (kept as `Drafting`), and every job whose Submit was clicked. It reports
the rows read and stored. The store is marked as replaced only when it was found and every row read
is in the ledger; otherwise the report names the rows left out and why. Repeating the import adds no
duplicates, and the store is not changed.

### Live run

The dashboard's home, **Live run**, draws the newest run as a graph: the sources on
the left, then each stage with the number of postings (sourced, scored) or jobs standing there, and
the side states under them. Each line between stages shows how many jobs of the batch have come
along it. While an agent works for a stage, a light runs round it, a dot travels the line into it
and the agent's name stands on it; above the graph each agent is named with the job it holds. It
reads the board again every 2 seconds. Open a stage for its jobs or postings, and a job for its
path (with what each stage took in and produced), its history, and the decisions on it:
hand back or retry, skip, and drop with a cause. **Columns** shows the same jobs as one column per
stage.

The page starts a dry or a live run (a live one asks first), stops, resumes and closes it, and,
while no run is open, shows the preflight checklist. All of it goes through the core's commands.

**Sources** shows, for the newest run, how many sources were read, what each gave and took of the
batch, and the boards that could not be read. Which sources are read is set under Settings.

### Needs you and Applications

The dashboard's **Needs you** page lists the jobs that wait for you, each with Hand back (with a note) and Skip: the commands
`hand_back_job` and `skip_job`. A job whose gate checks failed has no Hand back.

**Applications** lists the ledger's applications: every entry that is `Submitted`, `Applied`,
`Replied`, `Interviewing`, `Offer`, `Rejected`, `Ghosted` or `Withdrawn`, yours and Otium's.
`update_application` sets a status (all of these but `Submitted`), contacts, notes, a follow-up
date and a deadline; each thing that changes is an event. The list is
searched and filtered by status and by who applied. An application is due, and listed under
**Due now**, when its follow-up date has come (`follow_up`), when its deadline is within 3 days or
past (`deadline`), or when it is still `Submitted` or `Applied`, has no follow-up date and
`pipeline.tracker.follow_up_days` days have passed since it went out (`no_reply`). A rejected,
ghosted or withdrawn application is never due. **Export** writes everything to a folder (`export_data`).

### Source switches and health

A run reads every source that is `on`. The sources are the company boards of the settings, the
Agentur für Arbeit searches and the boards of the collected set; `list_sources` names each as
`system:board`. You switch one off or on with `set_source` or on the **Sources** page. A source
that gives nothing but an error in three runs in a row is `paused` with the reason, and stays so
until you switch it on, which also forgets the failures. A read that gave some postings counts as
no failure. A resumed run does not read a source again, so a run counts once.

### Job portals

An agent reads the portals, in Otium's browser, signed in as you (`otium login`). A **saved
search** is a portal, keywords and a place; until you first change them they are every keyword of
the job board settings on every board named there. When a run starts sourcing, each portal with a
search switched on becomes a task, handed out by `next_task` before the jobs' tasks, one at a time
and never while an application is in the browser. The agent counts every page with
`open_portal_page` (the caps and pacing of `pipeline.caps`), asks `check_portal_listings` which
cards to open and hands the postings to `record_portal_postings`, where they meet the ledger,
filters, scoring and shares like any source's, early selection included. Sourcing ends once the
portals are reported, the batch is full or `search.discovery_budget_minutes` have passed; an
agent that never takes the task therefore delays the batch by that long.

A portal that is not signed in is left out of the run, which names it. A login wall, CAPTCHA or
warning reported with `report_portal` blocked stops that portal for 24 hours and no other; three
blocked runs in a row pause it until you switch it on. An application that has to go through a
portal's own form still waits for you.

### Your own boards

Paste a career page or the address of a company's board on the **Sources** page, or give it to
`preview_board`. An address of a known applicant tracking system is recognised as it is; any other
`http` or `https` page is opened once and searched for a link to, or an embed of, such a board
(the first one found counts). The board is read once and its postings shown; nothing is saved until
`add_board`, which lists it with your companies. A board already listed there or among the search
sources is refused. `remove_board` takes a listed board out again; a board that only the collected
set has cannot be removed, only switched off.

### Shares and budgets

A batch is divided between three kinds of source: job portals, the Agentur für Arbeit and company
boards (your own, those of the settings and the collected set). Selection first fills each kind's
share with its best fresh jobs, then gives the slots a kind could not fill to the next best jobs of
any kind. Only the kinds a run reads divide the batch, in proportion: while a run reads no
portal, the other two split it. Early selection stays within a kind's share, so a kind read fast
cannot take another's slots. A **budget** is the most fresh postings (those that pass the ledger
and the filters) a run takes from a kind; once spent, the kind's other sources are not read and
further postings are filtered with that reason. A slot a closed posting frees goes to the next best
job of any kind.

The starting shares are Germany's: portals 70, Agentur für Arbeit 20, company boards 10. Change
them on the **Sources** page, under Settings or with `set_shares`; `--preset=germany` puts them
back and removes the budgets.

### Employer replies

The service that has the mailbox (the pipeline server, with the settings of
[mail](../setup/mail.md)) reads it every 30 minutes, and at once after `read_replies`. It opens only
mail to the account address, the reserve or your profile's email, from a sender that can be an
employer of an application of the last 90 days, and each mail once. A mail whose subject is about a
portal account (verifying an address, a code, a password reset) answers no application. A rejection moves the
application to `Rejected`, an interview invite to `Interviewing`, another reply from the employer
to `Replied`; a confirmation changes nothing, and so does a mail that would move an application
backwards or that is older than one already applied. An offer is not read from mail: set it
yourself. A mail that reads two ways or fits several applications is listed on the Applications
page until you place it. The event of a change names the mail; its text is not stored.

### Export

`export_data` writes `ledger` and `events`, each as `.json` and `.csv`, with every entry and event,
archived entries too. `folder` is an absolute path to a new or empty folder, so
that nothing is overwritten; without it a new folder under `exports/` in the user data directory is
used. The files are readable by you only, and hold nothing of the settings or the Keychain. In the
CSV a value that a spreadsheet would run as a formula starts with `'`; the JSON has it as it is.

### Profile and stories

The profile is the only place your facts live: `otium.db` keeps every version, and a run reads
the newest, never a file. A run is refused until a profile is kept. You change it on the
**Profile** page or with `save_profile`; a field that fails its check, or an edit made from a
version that has moved on, is refused. An agent can read the profile and propose a sentence for
one application (`propose_provisional`); it cannot change a fact.

`import_profile` keeps `profile/profile.json` of your data folder as the first profile, once; it
is refused when one is kept. `export_profile` writes the newest profile back as that file, owner
readable only, and copies a file it replaces beside it as `<name>.before-<time>`. Editing the file
by hand changes nothing until you import it. The first time a database that an earlier Otium
filled with the profile as text is opened, the profile is moved into the new store: a copy of
`otium.db` is made first as `otium.db.before-one-profile-<time>`, a value you already set is never
replaced, and each difference is listed in the `profile_migrated` event.

The CV commands still read a profile in their own text format. For each command the core makes
that text from the kept profile in a temporary directory, with the story cards beside it; it is
never kept. Story cards stay read only (`list_story_cards`, `get_story_card`) until the base CVs
replace stories.

### Evidence

A story is also kept as evidence: atomic facts that a letter's claims can be traced to. Tailoring
does not read it yet; it still reads the story cards.

`save_story` takes the whole story, and each save is a new version; none is edited or removed.
Only you save one. `based_on` is the version you edited (0 for a new story); a save based on a
version that has moved on is refused.

| Field | What it holds |
| --- | --- |
| `id` | The story's name: letters, digits, dots, dashes, underscores |
| `kind` | `job`, `project` or `study` |
| `for_whom`, `dates`, `role` | Who it was for, when, and your role (`role` may be `""`) |
| `team` | `alone` or `with_others` |
| `facts` | At least one. Each has an `id` that stays the same in later versions, `says` (one true thing, in English), `kind` (`action`, `tool`, `number`, `outcome`, `constraint`, `lesson`), `tools`, `qualifiers` (what must be said with it, such as `co-developed`) |
| `facts[].number` | For a fact of kind `number` only: `value`, `meaning`, `basis` (`measured` or `estimate`) and `source` (`""` when not known) |
| `facets` | The ways the story can be told: a `name` and the ids of the `facts` it rests on |
| `absences` | The absence list: what must never be claimed about the story |

A skill of your profile is `backed` when a fact in the newest version of some story names it in
`tools`, ignoring case and a version or bracketed detail (`Python 3.12` is `Python`); otherwise
it is `listed_only`.

#### Moving a story card

An agent turns a story card into a story: it reads the card and the library sentences about it
(`get_card_move`) and proposes the story under the card's id (`propose_story`). You compare the two
on the **Move story cards** page and approve or reject. A new proposal replaces one still waiting;
once the story is in the store the card cannot be proposed again. The card is never changed.

A proposal is refused, then and again at approval, when it loses any of these:

- **A number.** Every run of digits in the card (`40`, `1,5`) must appear in some fact's text, number
  value, tools or qualifiers. The card's `id`, `kind`, `dates`, `for_whom` and `role` are not counted.
- **A qualifier.** `about`, `around`, `roughly`, `approximately`, `nearly`, `almost`, `up to`,
  `at least`, `more than`, `less than` or `~` before a number must be on a fact that holds that
  number. `co-developed`, `co-built`, `co-authored`, `helped`, `contributed`, `assisted`, `solo`,
  `early version`, `early stage`, `prototype`, `proof of concept`, `pilot`, `beta`, `in testing`,
  `in development`, `in progress`, `not yet`, and every item of a card's `qualifiers` list, must be
  in some fact.
- **An absence item.** Every item of `facts_i_must_not_claim` must be in `absences` word for word
  (case and spacing aside).

`export_stories` writes one `evidence/<id>.yml` per story, with the fields above, at its newest
version; a file it replaces is copied beside it as `<name>.before-export-<time>`.
`import_stories` reads them into a database that holds no story yet; if one file cannot be read,
none is imported.

### Documents

The database is the only place the documents live. Upload them on the **Documents** page, then
set, for each PDF, the name the employer sees, the language of the applications that get it and
the role types that get it; also the names of the CV, the cover letter and the merged PDF, and the
order of the merged PDF. Only a PDF of at most 10 MB that can be merged is taken. A replaced
document keeps its earlier versions, each of which can be opened and taken into use again, and a
removed one stops being sent but keeps its history. No file of the user data directory is read
for the documents, and no rule has to be written: a user who uploads a PDF sends it to every
application, and the CV and cover letter are built for each job under plain names.

`export_documents` writes the PDFs and a `documents.json` into a folder, and `import_documents`
reads such a folder into an empty database, to move to another computer or to start from files;
nothing is read from it afterwards. A database that kept upload rules before settings existed
carries them over once: each rule becomes settings, a rule with a file per language becomes one
file for each language, and every PDF already uploaded stays listed.

### Plugins

Every command that names a harness takes its id from the registry in `src/harnesses` and refuses an
unknown one with the ids that fit (those with a plugin for the plugin commands, those that can be
started for `set_schedule` and `start_agent`, which also takes `hermes`). A harness file says which of
three things it can do: answer a prompt for a model role, hold Otium's plugin, and be started headless
for a run; adding a harness is adding that file, nothing in `plugins.ts`, `schedule.ts` or
`commands.ts` changes. `install_plugin` with no harness named installs for each harness with a plugin
that is found on this computer and answers `installed` and `skipped` (with the reason, such as "OpenCode is not found").

`install_plugin` puts the same skills (`otium-run` and `apply`, byte for byte those in
`hermes/skills`) and the address of the service and of the browser into a harness, with
the harness's own commands. Installing again replaces the earlier install; `remove_plugin` takes
it out. No model is chosen and the pipeline token is written nowhere.

- **Claude Code**: a marketplace in `.plugins/claude` in the user data directory, added and
  installed for your user as the plugin `otium`, with the servers `otium` and `browser`.
  Each time Claude Code connects, the plugin reads the token from the Keychain item
  `otium.pipeline-token` (macOS may ask once to allow it).
- **Codex**: the skills are copied to `~/.agents/skills` and the servers `otium` and
  `otium-browser` added with `codex mcp add`. Codex reads the token from
  `AUTOPILOT_PIPELINE_TOKEN`, which must be set when it starts. A skill of the same name that is
  not Otium's is not overwritten.

The **Agents** page lists Claude Code, Codex, OpenCode and Hermes that are found on the Mac, with
whether the plugin is installed (from the install event and the files it put there), when the
agent last gave a command (from the events, by the client name it connected with), a warning
when it has a browser tool of its own (read from its config, never written) and a button to
install, check the connection or remove, each after a confirmation. Hermes is listed
but set up by `scripts/otium.sh up`.

- **OpenCode**: the same skills in `~/.agents/skills`, which it shares with Codex (removing one
  keeps them for the other). Otium shows the entry for your `opencode.json` and never writes
  that file. OpenCode cannot be scheduled.

The server's address comes from
`AUTOPILOT_PIPELINE_MCP_URL` (default `http://127.0.0.1:8930/mcp`, of which `/mcp` is used)
and the browser's from `PLAYWRIGHT_MCP_URL` (default `http://127.0.0.1:8932/mcp`).

### Schedule

`set_schedule`, or the Agents page, has launchd start Hermes, Claude Code or Codex headless on the
chosen days at a time (this Mac's time) to work a run: a dry run unless `dry_run` is false. It is
the one scheduler, launchd job `dev.otium.core-run`; setting or removing a schedule also removes
the `dev.otium.nightly` job of earlier versions. When `agent.start` names no agent, the scheduled
one is picked, because the agent ends its session when no task waits and the service starts it
again. Install the plugin into Claude Code or Codex first. No model is chosen: the harness uses its
own.

launchd runs a small script in `.schedule` in the user data directory, which starts the services
when they are down (`otium ensure`), reads the pipeline token from the Keychain, starts the agent
and records how it ended. The output goes to `.schedule/run.log`; a start that failed is shown with
the end of that log. The Mac must be awake at the time.

### Job stages

A job in the pipeline moves through `sourced`, `scored`, `selected`, `checked_open`,
`tailored`, `gated`, `staged`, `applying` and `applied`; its state is the last stage it reached.
It may leave them as `needs_you`, `retrying` (with what it waits for), `closed` (the posting is
gone) or `skipped`. A job that waits goes back only to the stage where it stopped. `applied`,
`closed` and `skipped` are final. Any other move is refused, with the same message on every
surface. Sourcing takes a job to `checked_open`, a tailoring task to `tailored`, the gate and staging
to `staged`, and an applying task to `applied`.

### Gate and staging

The pipeline server gates every tailored job of the running run itself. A job is skipped when its
fit check says skip, or when its match is below the ask band and it misses more must-haves than
you tolerate. Any other job passes when its truth and ATS checks passed, it needed no critical new
text, and what the writer model wrote passed its checks and the judge; it is
staged by itself, whatever its match band or application system. A job that fails a check is
`needs_you`, stopped at `gated`, with every reason after "the gate's checks failed:"; it is never
sent as it is, so `hand_back_job` is refused for it: apply yourself and drop it as already
applied, or skip it. Nobody approves single applications.

A staged job has the CV, the letter and the curated documents copied into
`{AUTOPILOT_STAGING}/{job id}/` as `documents.yml` says. A job whose staging fails goes on from
staging when it is retried (see Failures); it is not tailored again.

### Open check and carry-over

A posting read in this run, or at most 6 hours earlier, goes to `checked_open` as it is selected.
An older one is asked for first, by the closed-posting rules of its runbook; the same happens to a
job that has waited that long for tailoring. A closed posting is dropped as `closed`, and once the
run has sourced, the best job selection left out takes its slot. At apply time the application page
is the check: the agent reports the task `closed`.

A new run first carries over every job that is not applied, closed or skipped: it keeps its stage,
and counts against `search.batch_size`, so sourcing fills only the free slots.

### Applying

A staged job gets an applying task; only one is held at a time, since there is one browser.
`next_task` hands the runbook, the apply URL, the staged documents and the personal fields.
On a job you handed back it also hands your note.
`ready_to_submit` clears the single click on Submit and names the Submit control by its snapshot
ref (`submit_ref`); in a dry run it says not to click, and the reported job stays `staged`. The
browser proxy records the click as sent (`submitClickedAt`) right before it passes the click on that
ref to the browser; until then it refuses every other action on the page, and afterwards a second
click on the same control on the same page. Before a clearance it refuses a click on a control
whose label says it sends the application ("Submit", "Send application", "Absenden", "Bewerbung
abschicken"; not "Apply" or "Bewerben", and not on a page that asks for a password), so that click
cannot happen unrecorded. Enter and scripts are not judged by label. An attempt that ends without a report (a lease that
runs out, a run closed or replaced while stopped) sends the job back to `staged` when no click was
sent, and to `needs_you` when one was. `record_submission` takes the proof through the browser proxy and
records its level (`proof.level`, strong or medium) with what showed it (`proof.by`, `proof.evidence`): the
page or one of its frames must be on the job's own site. Only then does `done` take the job to
`applied`, which writes the tracker row as Submitted. Once Submit was cleared, the job is never
cleared again, and a task that fails goes to `needs_you` rather than being retried. Proofs are saved
in `{AUTOPILOT_PROOF}/core/{run}/{job}/`.

Not yet in the core: applying on job boards (such a job waits in needs you to be applied to by
hand), portal accounts and verification mail, and a confirmation mail as proof.

The causes of `drop_job` are `other` (the default), `already_applied` (the ledger and the
tracker then have the role as Applied), `posting_closed` (the job is closed), `no_way_to_apply`
and `duplicate`.
