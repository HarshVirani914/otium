# Changelog

All notable changes are listed here, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project follows [Semantic Versioning](https://semver.org/); while it is below 1.0, a minor version may change behaviour.
Releases are tagged `vX.Y.Z` (the `create-otium` installer has its own `create-otium-vX.Y.Z` tags).

## [Unreleased]

### Changed

- **New documentation.** A short README, one tutorial ([Get started](docs/get-started.md)), guides for one task each, and reference pages checked against the code. Pages about the first pipeline are gone, and the credits moved to `CREDITS.md`. The setup step `otium init nights` is now `otium init notifications`.

### Added

- **Search works by itself.** While Otium runs, it reads the Bundesagentur every 2 hours and company boards once a day into the job list, with no run, agent or model, and `otium search_now` reads them at once. A source that fails is tried again later and holds up no other. Switch it off with `search.reading.on`.
- **The company list grows.** An employer whose job fits one of your saved searches has its own board read from then on, with the reason shown; one you remove stays away.
- **A job list.** Every job found is kept once, with links to every place it is listed, and can be searched by words, place, kind, level, work mode, language, German level, salary, source and date (`otium search_jobs`).
- **A Jobs page.** Search and filter every found job in the dashboard, open its links, hide what does not interest you, and save the filters as a search. The filters are in the address, so Back undoes one. It needs no run, model, agent or CV.
- **A saved search can only show jobs.** New ones do, unless you switch on applying; the ones you have are still applied for.
- **Your saved searches decide what every source is asked for.** Each has up to five queries, sent to the Bundesagentur and to every job portal; the separate keyword lists for both are gone. Your old keywords move into the search whose kind of job they name. No portal is read until you name it; portals you already used stay on.
- **Every claim in a written letter is traced.** The writer now says which of your facts, your profile, the posting or the logistics paragraph each claim rests on, and the application keeps that list. A claim with no source, a source the writer was not given, a number that differs from the fact it names or a dropped qualifier keeps the job in Needs you, like the other letter checks.
- **Start date, hours, location, permit and availability are written by code.** Every cover letter now gets one logistics paragraph built from your profile and the posting, in English or German, in both letter modes; your library's `logistics` sentences are no longer used. A student profile never says full-time, in the letter, its sidebar or the CV's availability line. Where you fall short of the posting (say, a contract longer than you are enrolled), the writer may frame it. The truth check fails a letter whose logistics differ.
- **Moving story cards into the evidence store.** Your agent reads a story card with the library sentences about it (`list_card_moves`, `get_card_move`) and proposes it as a structured story (`propose_story`). A proposal that drops a number, a qualifier ("about", "co-developed", "in testing") or an item of `facts_i_must_not_claim` is refused. The new **Move story cards** page shows each proposal beside the old card; only you approve or reject it. Cards are not changed, and tailoring still reads them.
- **Cover letters written from your stories** (Settings, Tailoring, Cover letter: `writer`). The writer model first plans (what the company needs, which of your facts answer it and where the gap is), then writes the letter in the posting's language from your profile and the evidence store. The letter is built and ATS-checked as before, and each application keeps the plan, the letter and the versions of the facts it was written from. The default stays `rules`; the CV is unchanged. A letter is sent without you reading it when it passes the checks: no number your facts, your logistics and the posting lack, no qualifier ("about", "co-developed") dropped, no skill or tool without evidence, no stock phrase and nothing from your absence list. One that fails waits in Needs you with each reason, and the run goes on. The checks match words, so a claim put in other words passes them. With no story kept, you get the `rules` letter and the reason is recorded. `npm run eval -- write --system NAME --real` scores this step.
- **Every MCP tool says what it may do.** Each tool declares the four annotation hints (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), so a harness can tell a read from a deletion before it calls one, and tool directories that require them accept the list. The Mailflare stand-in's three tools declare them too.
- **Evidence store.** A story can now be kept as single facts with stable ids, each with its tools, qualifiers ("co-developed", "in testing") and, for a number, its value, meaning, basis and source; with facets (the ways the story can be told) and an absence list. Every save is a new version and only you save. New commands: `list_stories`, `get_story`, `save_story`, `list_skills` (each profile skill as backed by a fact or listed only), `export_stories` and `import_stories` (`evidence/<id>.yml`). The example user has its stories in this shape. Tailoring still reads the story cards.
- **Writer and judge model settings** (Settings, Tailoring). Choose the model that writes your CVs and cover letters and the one that checks them claim by claim: Claude Code or Codex on your own subscription, or your OpenAI-compatible endpoint. The default writer is Claude Code's `sonnet`, the default judge its small `haiku`; the judge can also be turned off, which leaves the decision to the code checks. A test button shows each model's answer or why there is none, and the page notes when both are the same model. Only the `writer` cover letter calls the writer; nothing calls the judge yet.
- **A tailoring eval** (`npm run eval`): writes cover letters for a fixed set of past postings with any model command, scores each with checks that need no model (numbers the facts lack, mentions of a requirement you cannot back, stock phrases) and a judge model's rubric, and compares the systems. Cases and results stay in your data directory under `eval/`. `docs/research/tailoring-survey.md` records how other tailoring tools work and what the first run found.

### Removed

- **The scheduled GitHub collection.** Otium reads every job source on your own machine, so the Collect workflow, `npm run collect`, the fetch before each start with its `--no-fetch`, `AUTOPILOT_COLLECTED` and the leak check with its Keychain and Actions key are gone. Starting Otium no longer waits for a collection. If you set them up, you can delete the Keychain entry `otium.collection-guard`, the Actions secret `COLLECTION_GUARD_KEY` and the folder `runs/collected`.
- **Per-job approval.** Otium applies fully automatically: the gate's switches (`pipeline.approval.*`, the watch list), `approve_job`, `edit_letter` and the dashboard's Approve and letter editor are gone. A job whose checks pass is staged whatever its match band or application system; one whose checks fail waits in Needs you with every reason and is never sent as it is, so Hand back is refused for it: apply yourself and drop it, or skip it. A fit check that would skip ends the job. Values you set for the removed settings are kept but ignored. The `Queued` ledger status is gone: an entry that had it takes the status its stage says, `Drafting` when it has none.

### Fixed

- **JOIN boards are read again**, after join.com changed its pages.
- **The employer's own application link of a Bundesagentur job is read again.** The service had renamed the field, so every such job led to its page on arbeitsagentur.de.
- **A company board is no longer given up after three failures on one day**, such as while the Mac was offline: only a board not found on three separate days is.
- **Chrome no longer opens on its own while no run goes.** A job waiting for you kept the agent's browser open to protect its tab, and opened a new window for it after every restart, when that tab was long gone. Closing the window yourself now works too.

## [0.9.3] - 2026-12-09

### Fixed

- **One folder per posting.** A posting that came back in a later run got a new job number and so a new `applications/` folder with a `_2`, `_3` suffix (Fiege had three, Pleil five). Tailoring now looks for the folder an earlier run made for the same posting, by its address or by company and a near-identical role, and goes on in it. The old PDFs are replaced; earlier versions of your uploads are untouched.
- **A job's documents are found from the ledger.** Tailoring writes the folder on the job's ledger row, so the dashboard lists a job's CV and letter even after the run that made them is gone.
- **A skipped role that was applied to anyway can be set to Applied** with `update_application`. It was refused ("not an application"), so a proof that arrived after a skip (Mercedes) could not be recorded.
- **Clearer refusals for `hand_back_job` and `retry_job`.** Each now says which tool fits the job's state, and the `hand_back_job` description says it is for resuming a job after the user acted; an agent gives a job to the user with `report_task` needs_you.

- **A handed-back job goes on in its open tab.** The task now carries `openTab`, the page the application stood on when it went to you, and the apply skill says to select that tab and never open the apply URL again while it exists. A second tab started a second application, which then asked for you again.

### Added

- `scripts/tidy-application-folders.ts` lists the folders that hold the same posting and, with `--apply`, moves the older ones to `applications/_archive/`. Folders the ledger points at are never moved, nothing is deleted.

## [0.9.2] - 2026-12-09

### Fixed

- **A sent application is recognised when the portal says "saved", or only promises an answer.** FIEGE's confirmation page read "Deine Bewerbung wurde erfolgreich gespeichert. Wir melden uns zeitnah bei dir." The application had gone through, but `record_submission` found no confirmation wording, so the job stayed with you and the agent retried it twice. A page with no form left now counts when it says the application was successfully saved or stored, or says "we will get back to you" / "wir melden uns" and names the application. A saved draft, or a promise that waits for your own Submit, still does not count.
- **Confirmation wording in more portals' words.** Taleo's "Online-Bewerbung - geschafft! Vielen Dank für Ihre Online-Bewerbung!" page and "vielen Dank für die Bewerbung" mail were not read as confirmations (the Mercedes application stayed with you although it had gone through). Pages and mails now accept any article and compound ("für die Bewerbung", "Online-Bewerbung"), "geschafft" and "application is complete".
- **A confirmation mail the reader attached to another application of the same employer can still prove this one**, when it names this job's role. Before, any mail already read was never looked at again.

### Added

- **`get_reply`: the agent reads a reply's subject and text on demand** (nothing is stored), and the agent may now place a reply with `settle_reply`, so it can decide which application a mail answers.

## [0.9.1] - 2026-12-09

### Fixed

- **A letter no longer tells one paragraph twice.** A story paragraph is left out when its text is the same as one already in the letter (the library can hold copies under several ids), and when a line written for this application is built from the same story card (`sources: stories/<story>.yml`); `decisions.md` says which story was left out. The Isar Aerospace letter had the freelance assessment platform in two paragraphs for this reason.

## [0.9.0] - 2026-12-09

Four things from the first long live run: one list of applications, an agent that is started again when work
waits, pages left for you that stay, and a record of which job made which portal account. After updating,
restart Otium; your tracker rows are moved into the ledger the first time the database opens, so stop any
older Otium service that is still running before you update, or it keeps writing the old table.

### Added

- **Open in the agent's browser.** On the Needs you page and in a job's sheet the main button now brings the
  job's page to the front of the agent's own browser window, where the logins and the half-filled form are
  (`show_tab`, also `otium show_tab --job_id job-48`). It selects the tab left for you, or opens the job's posting
  in a new tab when it is gone, and works with no agent running. "Open in this browser" stays as a small link.
- **The service starts your agent when work waits for one.** If a run is open and not paused, a task an
  agent could claim now is queued, no agent holds a lease and none has called the core for 3 minutes, the
  service starts the agent you picked, once, and waits 10 minutes before it tries again; each attempt is
  recorded as an `agent_started` event by `pipeline`, a start that fails as `agent_start_failed`, and three
  in a row are notified. The settings are `agent.start`, `agent.wake_minutes` (`0` turns it off) and
  `agent.cooldown_minutes`, read from the settings store at once. A started agent has its own worker id and
  script, `start_agent` is refused inside the cooldown or while an agent asks for work unless `force` is true,
  and `get_board` shows `lastAgentCall`. The Run page's agent pick is now the `agent.start` setting instead of
  a browser setting; one kept in your browser is moved over once, **which also turns the automatic start on
  for you**: set `agent.wake_minutes` to 0 to keep starting the agent by hand.
- **"Waiting for an agent"** shows on the Needs you page and in the job sheet after Approve, Hand back or
  Retry when no agent holds a task, with a button to start the picked agent.
- **Which job used which portal account.** Every account step the agent takes (`account_made`, `account_signed_in`, `account_rejected`) is now an event on the job, with the site, the login email and whether the site confirmed it; before, none was recorded, so the dashboard could not tell which jobs had an account. The job sheet and the Needs you card show "Account on site: email, made date, confirmed yes/no" with a Show password button (the existing click-guarded vault login), and the Portal accounts page lists the jobs that used each site. The account is on the job as soon as `fill_password` makes it, so a job that stops at a CAPTCHA still shows it. Never a password in an event.
- **The agent signs in instead of making a second account.** `get_account` also says which of the user's other jobs already used the site, and when (`usedBy`).

### Fixed

- **One letter story without German text no longer stops a German letter.** An approved library item with no text in the letter's language is left out of the selection and named in `decisions.md` ("Left out, no German text"), instead of failing `run_cv select` for the whole job.
- **A page left for you is no longer closed by the agent.** When a job goes to you from applying, the page it
  stood on is recorded (only a page the agent read within ten minutes in its open session), and while the job
  needs you the browser proxy refuses to close that tab, navigate it away or act on it, saying why. The agent is told to open a new tab; the tab is the agent's again once the job moves on.

### Changed

- The run skill ends its session after 10 quiet minutes with the run left open, since the service starts an agent again when a task waits; the run is closed only when told to or when no job can still become a task. The headless prompt says the same.
- **One list of applications.** The tracker and the ledger became one: `otium tracker`, the dashboard and the
  core read and write the same entries, so a change shows everywhere at once. Your tracker rows are moved
  over once and the old table stays as a backup. `otium tracker clean --delete` now deletes the folders and
  keeps each entry, archived, so that no run applies to the role again. `export_data` no longer writes
  `tracker.json` and `tracker.csv`, and the Applications page has no "Read the tracker" button.

## [0.8.0] - 2026-12-07

The first tagged release since 0.5.0: it also brings what 0.6.0, 0.6.1 and 0.7.0 below list. After updating,
restart Otium. Your documents, rules and an `answers.yml` are carried into the database.

### Removed

- **The first pipeline.** The core is now the only pipeline: its commands are `otium <command>`, agents reach it at `/mcp`, and the run skill is `otium-run`. Gone with it: Apply now, Keep going, taking over a browser tab and needs-you screenshots from the dashboard, the run history pages, the Get ready checklist (preflight replaces it), model token usage, closing idle tabs after a run, the limit on parallel model calls, and the growth of the company registry.

### Changed

- **Documents live in the database, and their rules became settings on each file.** There is no `documents.yml`
  and no rule to write: upload a PDF and it goes with every application; change the name the employer sees,
  the language and the role types that get it on the Documents page, with the names of the CV, the cover
  letter and the merged PDF and the order of the merged PDF. A rule you kept before is carried over once, and
  every PDF you uploaded stays. `import_documents` now only seeds an empty database from a folder, and
  `export_documents` writes a backup of the PDFs and a `documents.json`. The `documents config` and
  `curated documents` preflight checks are gone, since the settings cannot be missing. The commands
  `set_document_rule`, `remove_document_rule` and `set_attachments` became `set_document`,
  `set_built_names`, `set_document_order` and `remove_document`.

- **Screening answers live in the database too.** The Answers page lists every saved answer to edit, give
  another wording, remove or back up; nothing reads `answers.yml` while a run works. An `answers.yml` you
  kept before is carried into the database once, when the core opens. `import_answers` only seeds an empty
  bank, and `export_answers` writes an `answers.json` backup.

- **The profile and stories are kept in the database only.** No run falls back to the files of your data
  folder: before a profile is kept, a run is refused and says so. `import_facts` seeds an empty database from
  those files once and is refused afterwards; you change your profile on the Profile page and `export_facts`
  writes a backup. The "File differs" badge is gone, since the files no longer matter.

- **Setup follows.** `otium init cv` keeps your profile and stories once they are your own, a new data folder
  no longer gets the example person's `answers.yml`, and no empty `documents/` folder is made. Upgrading with
  a `documents.yml` and no uploaded document refuses a run until you upload your PDFs or remove the file.

### Added

- The Start buttons on the Run page launch the agent picked next to them (Claude Code, Codex or Hermes), or
  none; before, they only opened the run and nothing worked it. A run that no agent has worked on for a
  while says so, with a button to start the picked agent. The command is `start_agent`.
- The status of an application is changed in its row on the Applications page, with no sheet to open first.
- A PDF you uploaded can be removed on the Documents page; its versions stay in the history.
- A job that takes no cover letter stages without one even when the user's rule for the built cover letter is
  set to every job; before, it failed at staging and was set aside. The run summary also counts the jobs set
  aside to try again.
- A user with no `answers.yml` has an empty answer bank instead of an error on the Answers page, and the
  first answer they save creates the file.
- A run refused for want of upload rules says so, in the dashboard and the terminal: uploading a PDF only
  keeps it, and the rules, one for the CV and one for the cover letter among them, say what is sent. The
  Documents and Live run pages show this and link to each other.
- A job that waits for a job board (stopped, or at its application cap) says why and until
  when, on the workflow board and in the answer to `next_task`.

- **A terminal session.** Plain `otium` on a terminal now shows the run and the jobs that need you, and takes `a 1`, `s 1`, `h 1`, `o 1` and slash commands with Tab completion. `otium <command>` prints text on a terminal and JSON in a pipe or with `--json`, and a mistyped command is answered with the nearest name.
- **Fixes from the first live acceptance run of the new core.** A job board posting that leads to a page another job already applies on is dropped as a repeat, also when that job came straight from the company's board, so one posting is applied to once. A portal's account mail (verification, password reset) no longer moves an application to `Replied`. The Workday instructions say to press Upload before filling the page.
- **First fixes from a real run of the new core.** The applying agent can open a job board page (`open_board_page`), which LinkedIn Easy Apply needs; the instructions say to upload before filling anything on a page.
- **The acceptance run works the new core.** `scripts/otium.sh acceptance` gives the agent the `otium-core` skill, the checker judges the core's runs and jobs, and the morning acts through the dashboard's commands. `list_answers` and `save_answer` list and answer the questions a job waits for, and a handed-back job gives the agent your note.
- **Confirmation mail as proof and the answers record (new core).** Every value written into a form is kept with its source and shown on the job. With no confirmation page the employer's confirmation mail proves the application, also when it arrives after the job went to you. Diversity questions are never answered in the agent's own words.
- **Applying through job boards (new core).** A job from a job board or the Agentur für Arbeit is followed to where it is applied to before it is tailored, with the employer's own description; one with no way to apply makes room for the next. A board's own form and LinkedIn Easy Apply are submitted under the board's caps and pacing, Easy Apply only with the job's own CV on the review step, and a login wall or CAPTCHA stops that board for 24 hours.
- **Portal accounts (new core).** On a company portal that needs an account, the applying agent registers or signs in with your account address, has the vaulted password typed without seeing it and reads the verification link or code, on that job's site only. A job board's login is still yours.
- **Run summary and retention (new core).** A run that stops or closes writes what was applied with proof, what waits for you, what was dropped and how long it took (`runs/summaries/core`). What a finished job left on the way goes at once, and agent logs, unsent drafts and unselected postings after 15 days; sent documents and proof stay (`run_retention`, yours; the pipeline also does it by itself).
- **Notifications and keep-awake (new core).** A job that starts to need you, jobs waiting for your approval, a stopped run with its counts and a model that stops answering are told once each, on your chosen channel and under silent mode; the Mac is kept awake while a run of the new core runs.
- **OpenCode too (new core).** `install_plugin` copies the same skills for OpenCode and shows the entry for its `opencode.json`, which is not written.
- **A schedule for the new core.** Pick Claude Code or Codex, days and a time on the Agents page or with `set_schedule`; launchd starts it headless to work a run, a dry run unless you say otherwise, and a failed start is shown with its log. `remove_schedule` takes it away. The current pipeline's schedule is left alone.
- **An Agents page (new core).** The dashboard lists Claude Code, Codex, OpenCode and Hermes found on the Mac with whether the plugin is installed, when each last worked, a warning when it has a browser tool of its own, and one-click install, connection check and removal after a confirmation. No model is chosen there (`list_harnesses`, `check_harness`, yours only). Confirmation dialogs now close when you say yes.
- **Plugins for Claude Code and Codex (new core).** `install_plugin` puts the same skills and the service's address into either harness with the harness's own commands, and `remove_plugin` takes them out. The pipeline token is written nowhere and the current pipeline's plugin is left alone.
- **Documents uploaded and assigned in the dashboard (new core).** PDFs of at most 10 MB are uploaded on the Documents page and assigned to rules there; `documents.yml` is imported once, a replaced document keeps its earlier versions, preflight names a rule without its document, and jobs are staged from what is kept (`import_documents`, `list_documents`, `upload_document`, `get_document`, `restore_document`, `set_document_rule`, `remove_document_rule`, `set_attachments`, `export_documents`). The page that lists the CVs and letters written for jobs is now called Written for jobs.
- **Profile and stories in the new core.** Import them once, edit them on the Profile and stories page, see what each approved version changed, restore any of them and export them back; a replaced file is kept beside the new one. Only you change a fact, agents can read and propose, and the new core tailors from the approved versions (`import_facts`, `list_facts`, `get_fact`, `save_fact`, `restore_fact`, `export_facts`). Numbers given as flags to `otium core` are now taken as numbers.
- **shadcn controls throughout the dashboard.** Dropdowns, suggestion boxes, dates, times, the agent choice and every "are you sure" question are shadcn components instead of the browser's own, so their arrows line up and they follow the theme.
- **A switch per case at the gate (new core).** A new application system, the ask band, a letter with newly proposed text, a company on your watch list and the application route are each `apply`, `ask` or `never`, under Settings, Gate. The strictest matching one wins and the job says which; with `never`, Otium does not apply and the job is yours. `pipeline.approval.new_system` is now such a switch; an earlier on or off still reads as `ask` or `apply`.
- **Dealbreakers, match percentage and bands in the new core.** Only your dealbreakers (work permit, place or relocation, German level, enrolment, weekly hours) reject a posting; a start date no longer does. A tailored job gets a match percentage with must-haves weighted most: it goes on from 80%, waits for you from 60%, and below that is skipped when it misses more than 2 must-haves (all three are settings). A fit check can skip a job on its own only by naming a dealbreaker; its other skips are put to you. A job's sheet shows the breakdown. The current pipeline is unchanged.
- **Job portals in the new core.** An agent reads LinkedIn, XING, StepStone and Indeed as a task, under the existing caps and pacing, and the postings are checked, filtered, scored and shared like any source's. Searches are saved per portal on the Sources page; a login wall or CAPTCHA stops only that portal. `otium core commands` no longer cuts off a long answer when piped.
- **Your own company boards.** Paste a career page or board address on the Sources page: the application system is recognised, the board is read once and shown, and it is saved only when you add it. Listed boards can be removed (`preview_board`, `add_board`, `remove_board`, yours only).
- **Shares and budgets per kind of source.** A batch is divided between job portals, the Agentur für Arbeit and company boards (Germany: 70, 20, 10); slots a kind cannot fill go to the next best jobs, and a budget caps how many fresh postings a run takes from a kind. Set them on the Sources page or with `set_shares` (yours only).
- **Switching sources and their health.** The Sources page lists every source with when it was last read, what it gave and a switch. A source that cannot be read in three runs in a row pauses itself and says why (`list_sources`; `set_source`, yours only).
- **Editing the letter before approving.** A job that waits for approval shows its cover letter on Needs you: reword, cut or take out paragraphs, then save, or save and approve. The documents are rebuilt and truth-checked; a wording that adds to your facts is refused and nothing changes (`get_letter`, `edit_letter`, yours only).
- **Employer replies in the new core.** The Otium service reads the mailbox every 30 minutes, or when `read_replies` asks, and moves applications to `Replied`, `Interviewing` or `Rejected`, never backwards. A mail that fits several applications, or reads two ways, waits until you place it (`settle_reply`, yours only). No mail text is stored.
- **Deadlines and follow-up reminders.** An application carries a deadline. `list_applications` says why each one is due: its follow-up date has come, its deadline is within 3 days or past, or nothing came back for `pipeline.tracker.follow_up_days` days (14) after it went out.
- **The dashboard as the rework describes it.** Live run (the home) counts the jobs along every line, lights the stage an agent works at and names what each agent holds; it starts, stops, resumes and closes a run, shows the preflight checklist, and a job's sheet shows what each stage took in and produced and takes your decision. New Sources page. Applications is searched and filtered, marks follow-ups that are due and exports. The sidebar is Live run, Needs you, Sources, Applications, Profile and documents, Agent and Settings, with the current pipeline's pages folded together.
- **A launcher switch to the new core.** `scripts/otium.sh run dry|live --core` runs Hermes on the new core, in a profile of its own with the new `otium-core` skill; without `--core` nothing changes. Agents get a `wait` command, and a run one pipeline left stopped no longer keeps the other's agent out of the browser.
- **The workflow graph.** The dashboard's home draws the new core's run live (React Flow): sources, stages with counts, the agent at work, and each job's path and history, with a stage-column view beside it (`get_board`). The current pipeline's run is on Run.
- **Needs you and Applications for the new core in the dashboard.** Waiting jobs are approved, handed back with a note or skipped in one click. Applications is the tracker view of the ledger, with the new statuses Replied and Ghosted, contacts, notes and a follow-up date (`list_needs_you`, `list_applications`, `update_application`).
- **Export in the new core.** `export_data` writes every ledger entry, event and tracker row to a folder of yours as JSON and CSV, from an agent, the dashboard API or `otium core`.
- **Retries and model outages in the new core.** A failed stage is tried again after 1, 5 and 15 minutes and then waits with its cause; a fixed cause sends every job waiting for it on. Only an unreachable model pauses a run, and it goes on when the model answers again. One job that cannot be worked on no longer holds up the others.
- **Applying, open checks and carry-over in the new core.** A staged job becomes an applying task: the agent gets the runbook, the staged documents and the personal fields, is cleared to click Submit once, and the proof from the confirmation page takes the job to applied in the ledger and the tracker. A posting read more than 6 hours earlier is checked before tailoring, a closed one is dropped and the next best job takes its slot, and a new run carries over every unfinished job and sources only for the free slots. `report_task` also takes `needs_you` and `closed`.
- **Gate, staging and approval in the new core.** A tailored job that passes the gate's rules gets its documents staged into its upload folder; one that does not waits in needs you with the reasons. A job whose staging fails for a missing documents config, curated document or profile waits for it and goes on from staging once it is there. Before a submit, `pipeline.approval.new_system` (on) and `pipeline.approval.always` (off) decide whether you are asked; `approve_job` is your yes.
- **Tailoring through tasks in the new core.** Each selected job becomes a task: an agent asks for it with `next_task`, holds it under a lease of 30 minutes, tailors it with the CV and letter commands and reports the outcome with `report_task`, which takes the job to `tailored`. Two agents never hold the same job, a lease that runs out returns the job to the queue, and a report on a task that is no longer the agent's is refused.
- **Sourcing and selection in the new core.** A started run reads its sources fresh by itself (the collected set, company boards and the Agentur für Arbeit searches; not yet the job boards), skips every role the ledger already has with a reason naming the entry, filters and scores the rest and selects the batch. A job scoring at least the early-select bar is selected while sourcing still runs. `get_status` shows how far it is, and `list_postings` what became of every posting.
- **Preflight in the new core.** `start_run` is refused, with a checklist of what is missing and how to fix it, when the documents config or a document it names, the profile, the tracker, the model settings or the pipeline token is missing. A job board that `otium login` has not seen signed in lately is only left out of the run. `preflight` shows the same checklist without starting a run.
- **Job stages in the new core.** Each job moves through its stages by one table of allowed moves. `get_job` shows its record (every stage, what it took in and produced, and every event), and `skip_job`, `retry_job`, `hand_back_job` and `drop_job` (with a reason) work the same from an agent, the dashboard API and `otium core`.
- **The ledger.** `import_ledger` takes the tracker and the history of earlier runs into one record of every job, one entry per role even where a board spells the company differently, and marks a store as replaced only when every row read is stored. Importing again adds no duplicates. `list_ledger` shows it, and `add_application` adds an application you made yourself, which later runs skip. Every ledger change is an event.
- **The first piece of the new core, beside the current pipeline.** It keeps its own runs in `otium.db`, with the commands `start_run`, `stop_run`, `resume_run`, `close_run` and `get_status` given the same way by an agent (`/core/mcp` on the pipeline server), the dashboard (`/api/core`) and `otium core`. A stopped run is resumed or closed for good, and every change is an event saying who made it, what changed, why and when. `otium run` and the dashboard still drive the current pipeline. At the end of the rework, `otium core` is merged into the main CLI commands.

### Removed

- **The CI workflow.** It ran the whole suite on every pull request and used up the Actions quota. Run `npm run typecheck` and the test files a change touches before a pull request. Collect, Release and Publish create-otium stay.

### Fixed

- **A role an earlier run already took on is not tailored again.** Discovery and selection checked only the tracker, so a role an earlier live run had submitted, handed to you (needs-you) or clicked Submit on came back under a new job id whenever a board named the company differently ("CHECK24 Services Personal GmbH" for "CHECK24 Vergleichsportal Mietwagen GmbH") and was tailored and applied to again. Both now also look at the runs' own history, by company and role, and skip it with the reason `earlier run: this role was already submitted in run-...`. A failed attempt is still tried again.

## [0.7.0] - 2026-11-30

### Changed

- **Settings are kept by Otium itself, not in files.** Every setting (what to look for, the job boards, scoring, caps and pacing, notifications, the agent, the model, the mailbox) lives in a settings store in the `otium.db` of your data directory, and is changed in the dashboard or with `otium settings list|get|set|reset|history`. A value is checked by the same rules the pipeline uses before it is saved, a refused change saves nothing, the page shows what would change (old to new) before you save, a setting can be reset to its default, and Settings, Changes lists every change with who made it. The pipeline server, discovery, the review UI and the launcher read the store only.
- **First start: your files are imported once.** `search.yml`, `pipeline.yml`, `companies.yml` and `autopilot.env` are imported into the store the first time any part of Otium opens it, and left as they are; after that they are not read for settings. A value you set before the files were first seen is kept. `otium settings import [file ...]` reads one in again, and `otium settings export [folder]` writes the four files back out (no secret in them) for sharing or backup. `autopilot.env` keeps `AUTOPILOT_DATA` and the other folders, since the store is found through them. How to move over is in [Moving to the settings store](docs/migrating-settings.md); the reason is in [ADR 0002](docs/adr/0002-settings-in-the-user-database.md).
- **The pipeline token is in the Keychain.** It is made once as `otium.pipeline-token` (a `runs/services/pipeline.token` from 0.6.1 is moved in, with the same token, so the Hermes gateway needs no restart, and the file is removed) and the launcher exports it as before. The review UI reads it from the Keychain when it starts an agent, so `runs/services/agent.token` is gone for the live stack. The own-agent page says where to read the token.
- **A bad value in a file no longer reaches a run.** A value that the pipeline would refuse (scoring weights that do not add up to 1, a maximum pause below the minimum, an unknown time zone) cannot be saved, so a tool no longer fails mid-run on a bad `search.yml` or `pipeline.yml`; a file value refused at the import is reported and the rest imported. Clearing every job-board search now means no board is read, instead of being refused.
- **The page is called Run, not Tonight.** A run can start at any hour, so the dashboard says run (Run, Runs, Past runs, Start a dry run) instead of night and tonight. `#tonight` still opens it.
- **One Settings page.** Everything a user may change is in one place with a list of sections on the left (What to look for, Job boards, A night, Notifications, Agent, Model, Mailbox, Portal accounts) instead of seven pages in the sidebar. It now also covers what only the files could change before: the places a job may be in and the regions a remote job may be open to, how old a posting may be, the highest German level, the job boards the browser reads with their searches, place and age, every board's caps for job pages, search pages and applications, jobs a night, search rounds, reading time, following board jobs to the employer, choosing early, the pause between actions and the time zone. A number is checked as you type, and a change the pipeline would refuse is refused whole, as before. The old addresses (`#model`, `#limits`, and the others) lead to their section.
- **Pipeline is a table.** Every application is a row with its status, fit and date; the bar on top splits them by status and filters them, a column header sorts, and the status of a row changes from the row. The board of draggable cards is gone, and with it the drag-and-drop libraries.
- **Tonight shows the night's data, not a drawing.** The phases are a stepper with the time each took, the jobs are split by outcome in one bar and listed as rows; the line map is gone.
- **A flatter look.** Neutral graphite surfaces instead of blue ones, ruled regions instead of cards inside cards, a smaller corner radius. Scarlet stays for the run only.

### Security

- **The dashboard cannot change what runs or where secrets go.** The generic settings routes refuse `agent.command` (it names the program an agent starts), `model.api`, `mail.imap_*` and `mail.mailflare_url` (a new server would receive the stored secret). Change the agent with `otium settings set agent.command` in a terminal; the Model and Mailbox pages forget the stored secret when the server changes, and `otium settings set` and `reset` do the same. The model endpoint must be an `http(s)` address and the Mailflare address `https`. Still open: no CSRF check on `POST /api/*` and no allowlist of agent programs.

### Added

- **Settings page over every setting.** Sections for What to look for, Job boards (with the company boards), Scoring (weights, choosing early, jobs a run, request limits: new), A run, Notifications, Agent, Model, Mailbox, Portal accounts, Keys and passwords and Changes. Settings that are read only when the services start say "needs a restart".
- **Keys and passwords.** A write-only view of the Keychain: the model key, the mailbox password, the Mailflare key, the vault key and the pipeline token, each shown only as stored or missing. Store, forget and, for the pipeline token, rotate (it says the Hermes gateway must restart once) from the dashboard or `otium secrets status|set|delete|rotate`. The vault key cannot be replaced or deleted from there; `vault.age` stays a file.
- **Agents can read the settings.** `get_settings` returns the settings with their defaults and whether you set them. There is no tool that changes one: an agent may not raise its own caps, change its pacing or model, or touch a secret, and its description says so.
- The settings the dashboard reads and saves now include `locations`, `freshness_days`, `german.max_level`, `early_select_score`, `route_board_jobs`, `discovery_budget_minutes` and `job_boards` of `search.yml`, and each board's search-page cap in `pipeline.yml`.

## [0.6.1] - 2026-11-30

### Fixed

- **Hermes was refused by the pipeline after `otium stop` and `otium start`.** Every start made a new pipeline token, but Hermes keeps one gateway daemon that outlives the stack and holds the token it first read, so each call ended in "a valid bearer token is required" (the agent saw `MCPError`, even for `get_status`) until Hermes itself was restarted. The live stack now keeps one token in `runs/services/pipeline.token` (readable only by you) and reuses it on every start. After this update, restart the Hermes gateway once so it picks the token up; later restarts of the stack need no Hermes restart.

## [0.6.0] - 2026-11-30

### Added

- **Agents can drop a job from a run.** `drop_job` removes a discovered or selected job that must not be applied to, and keeps the reason on the job. The reason is checked: one of `already-applied` (with evidence of where the application is on record), `posting-closed`, `no-way-to-apply` or `duplicate` (with the job that stays), and a sentence of at least 30 characters saying what was seen and where. A poor fit is never a reason, a job that is already drafting or further along is refused (flag it instead), and an agent may drop at most 8 jobs in a run. An already-applied drop also writes an Applied row to the tracker, so no later run picks the job up. Before this, an agent that found a selected job already applied had no way to take it out of the run.

### Changed

- **The four job boards come first.** Selection now ranks jobs found on LinkedIn, XING, StepStone and Indeed before jobs from company boards and Bundesagentur, which only fill the slots the boards leave. Within each group the order is as before: score, then newest posting.

### Fixed

- **The agent could not read the job boards.** `get_board_searches` returned a `freeAt` field that its own output schema did not list, so every client that checks results against the schema (Hermes does) refused the answer. The agent then skipped LinkedIn, XING, StepStone and Indeed, and the run drew its jobs from company boards and Bundesagentur alone. The schema now lists `freeAt`, and a test checks every field the tool returns against it.
- **A job you had already applied to was tailored again.** The tracker matched a posting to an application only when the company name was the same after removing legal forms, so "HUK-COBURG VVaG" did not match "HUK-COBURG Versicherungsgruppe" and "Swiss Life Holding" did not match "Swiss Life Deutschland". Two names now match when one starts like the other or they share their first two words; the role must still match, and companies that only share a first word ("Deutsche Bank", "Deutsche Telekom") stay apart.

## [0.5.0] - 2026-11-30

### Added

- **Silent mode.** For running Otium while you sleep or are out: no macOS notification or chat message while it is on, for a job that needs you, jobs waiting for approval or a run ending. Runs, the Needs you page and the browser banner go on as always. When silence ends you get one message listing what you missed. Switch it in Settings, Notifications (also quiet hours every day, for example 23:00 to 08:00), with `otium quiet on|off|hours HH:MM HH:MM`, or from the menu bar item.
- **Schedule runs on chosen days.** A run can start by itself at a time you pick, every day, on weekdays, weekends or the days you tick (Tonight, `otium schedule 08:30 live mon,wed,fri`, or the setup). The services start by themselves when they are down.

### Changed

- **A run can start at any hour.** The 22:00 to 07:00 run window is gone: nothing is refused for the time of day and no run is stopped by the clock. The otium-run skill still told the agent that tools were refused outside the window, so Hermes answered that a run had to wait until the evening; the skill, the runbook and the docs now say a run starts whenever you ask. A `run_window` key left in `pipeline.yml` is ignored.
- **The job boards' caps count the last 24 hours**, not a calendar night, so a run that starts at any hour, or two runs a few hours apart, never take more from a board than one day's caps. A board stopped after a warning stays stopped for 24 hours. `get_site_limits` says when a used-up cap has room again (`freeAt`).
- `otium start` no longer keeps the Mac awake until 07:00; it stays awake for as long as a run runs, at any hour (`start --until HH:MM` holds it longer).
- The settings page "Nights and limits" is now "Limits" (time zone, pacing, caps).

## [0.4.2] - 2026-11-30

### Fixed

- **Every Hermes prompt failed with "HTTP 405: Method Not Allowed".** Hermes calls the model proxy at `/v1`, and the proxy added that to the endpoint's base URL, which already ends in `/v1` for most endpoints, so the call went to `.../v1/v1/chat/completions`. The proxy now drops the harness's own `/v1`.
- **Chats saved before the rename to Otium could not be opened ("Could not check otium's Bot Chat registry (storage_unavailable)").** Hermes ties each chat to its profile's name, and `otium migrate` moved the profile but left the chats under `job-autopilot`. `otium migrate` now also renames them (after a backup of `state.db`), and refuses to while the Hermes gateway is running.

## [0.4.1] - 2026-11-30

### Added

- **The menu bar shows when it is working.** Clicking Start, Stop the run or Stop everything turns the item into "Starting...", "Stopping the run..." or "Stopping..." and greys out the menu until the command ends, so there is no doubt it took the click or chance of a second one.

### Fixed

- **Picking an agent in Settings did not change the agent for the run.** The services read `autopilot.env` into their environment when they start, and the environment won over the file, so the dashboard kept using the old agent, model, effort, endpoint and mail settings until a restart. A save now takes effect at once. The agent choice is also a list of cards that say what each agent is, which one is in use and which are not on this Mac.
- **Setting up your own agent is explained step by step.** Settings, Agent now says what the optional "start nights from your agent's app" route is for and shows the real setup: `otium init agents` installs Otium into Claude Code, Codex, Antigravity CLI and OpenCode with each agent's own commands, then you ask the agent to start tonight's dry run. Other MCP apps (Cursor, Claude Desktop) get the two server addresses and the token. Agents have their logos.
- **A model endpoint, model name or mail server with a line break in it gets a clear error.** The dashboard refused it before, but only after dropping the stored key or password and with a server error. It now checks every value first, so nothing is written or forgotten, and an endpoint address with a space or that is not a valid URL is refused too.

## [0.4.0] - 2026-11-30

### Added

- **Model and mailbox settings in the dashboard.** Settings now has a page for each topic: Model, Mailbox, Agent, Search, Nights and limits, Portal accounts. On Model you set the endpoint, the main, fallback and screenshot models and the API key (kept in the Keychain, never shown again), load the endpoint's own model list, and test a model with a real call. On Mailbox you choose IMAP, Mailflare or none, set the account and reserve addresses, and test the sign-in. Search gets chips for titles and a list of words to leave out; Nights and limits gets the time zone. Saving a model or mailbox says the services must restart to use it.

### Fixed

- **`otium init mail` with no mailbox made `pipeline.yml` invalid.** It wrote an empty account address, which the config check rejected; an empty address now means no portal accounts, as documented.

## [0.3.1] - 2026-11-29

### Changed

- **`otium update` refreshes the menu bar item.** If the SwiftBar plugin is installed, an update rewrites it from the new version, so there is no second command to run. It never installs the plugin by itself.

## [0.3.0] - 2026-11-29

### Changed

- **A clearer dashboard**. A sidebar with grouped pages and folding sub-menus replaces the top-level tabs: Night (Tonight, Needs you), Jobs (Pipeline, Held for approval), Past nights (Nights, Documents, Employer replies), Your facts (Answers, New library text) and Settings. Every old link still opens its page. Tonight opens with a Get ready checklist while the model, mailbox, agent, job titles or job-board logins are missing, and shows a banner instead of a panel when jobs need you. History became Nights, one plain row per night. The sidebar foot says whether the services answer.

### Fixed

- **The menu bar item's Start and Stop did nothing visible.** SwiftBar runs a menu action without the plugin's PATH, so `otium` never found Node. Start opened a Terminal window. The actions now carry their own PATH and run in the background.
- **Hints name the `otium` command**. `otium start`, `doctor`, the dashboard and the launcher's errors now tell you to run `otium start`, `otium stop`, `otium vault` and `otium on-demand install` instead of `scripts/otium.sh ...`. After `otium start`, the launcher suggests `otium run dry` first.
- **`otium login` read a signed-in Indeed as signed out.** Indeed sends a signed-in browser from its account page to `secure.indeed.com/settings`, which the check took for a login page. It now counts as signed in, and Cloudflare's "Additional Verification Required" page counts as a security check.

### Added

- **Status you can see**. Bare `otium` shows whether the services run (`● running: ...` or `○ stopped`) with the command that fits. `otium menubar install` adds a SwiftBar plugin that shows a grey or orange dot in the macOS menu bar and a menu with Open the dashboard, Stop the run and Stop everything.
- **`otium doctor` checks the `otium` command**. It warns when `otium` is not on the PATH and points to `./otium init finish`, which links it. `npm create otium` run again reopens the setup in the existing checkout instead of refusing (create-otium 0.1.2).
- **A splash screen for `otium`**. Run with no command it prints the Otium mark in text next to the name, version and the first commands (`init`, `login`, `run dry`, `open`, `help`). It drops the mark when the output is piped or narrow and follows `NO_COLOR`; `otium help` still lists every command.

## [0.2.0] - 2026-11-29

### Added

- **`otium update`**. Pulls the newest Otium (fast-forward only, refuses uncommitted edits to tracked files), runs `npm ci` when the lockfile changed and rebuilds the dashboard when `web/` changed. `otium doctor` has a new "Otium" section that warns when the copy is behind `origin/main` or the packages or dashboard build are older than their sources. `./otium` reinstalls packages when `package-lock.json` is newer, and `scripts/otium.sh up` rebuilds a stale dashboard.
- **Manual CV-tools mode** (#137). `otium cv fit|select|check-truth|build|ats-check|provisional` and `otium tracker ...` run the CV tools from any folder against your data directory. `otium skills install|remove [claude|agents] [--project DIR]` copies three skills for your own agent into its skills folder: `otium-apply` (a manual variant of `apply`, with no pipeline, browser or submit steps), `otium-tracker` and `otium-sync-profile`, ported from the Resumes repository into `cv-skills/`. `otium init cv-tools` sets up only this: data, details, CV, Chromium and poppler, and the skills, with no Hermes, browser, vault, mailbox or model. See `docs/setup/cv-tools.md`.

### Changed
- **Comments rewritten** (#140). Every source, test, web and script file starts with a short header saying what it is for; comments explain why instead of citing issue numbers or dates; settings no longer sit in file headers and are listed in `docs/reference.md` (new "More settings" section). The comment rules are in `AGENTS.md`. Code is unchanged apart from dropping two issue numbers from tool descriptions.

- The local HTTP servers (pipeline, review, model proxy, browser proxy, mock site) share one request-body reader and JSON reply helper (`src/util/http.ts`) instead of four copies (#139).
- `src/cli/init.ts` (928 lines) is split into the entry (73 lines) and one file per setup step in `src/cli/init/` (`tools`, `agents`, `data`, `you`, `cv`, `search`, `mail`, `model`, `passwords`, `nights`, `finish`, plus the shared wizard helpers, regions and the cv-tools mode). Behaviour is unchanged (#139).
- `src/discovery/discover.ts` (644 lines) is split by seam: `selection.ts` (rank and select the top jobs), `registry-ops.ts` (import the seed lists, validate boards, note what a read tells the registry) and `board-read.ts` (adapter context, company override, parallel fetching). Callers import from the new modules; behaviour is unchanged (#139).
- `src/review/control.ts` (501 lines) is split into `control-config.ts` (paths and the chosen agent), `schedule.ts` (the daily schedule), `tonight.ts` (run views and starting a run) and `settings.ts` (what Settings shows and saves). Behaviour is unchanged (#139).
- `web/src/morning.tsx` (968 lines) is one file per view in `web/src/morning/` (`summary`, `documents`, `provisional`, `queued`, `answers`, `vault`, `history`, and the hooks they share). The unused `MORNING_ICONS` export is gone. The pages import the views directly; nothing looks different (#139).
- `web/src/App.tsx` (534 lines) keeps the shell, polling and page routing (299 lines); the needs-you job card and the live line with the Apply now button are in `web/src/needs-you/` (#139).
- **The model proxy is provider-neutral** (#138). The endpoint and models are `AUTOPILOT_MODEL_API`, `AUTOPILOT_MODEL_MODELS`, `AUTOPILOT_MODEL_VISION_MODELS`, `AUTOPILOT_MODEL_MODEL`, `AUTOPILOT_MODEL_VISION_MODEL` and `AUTOPILOT_MODEL_PROXY` (one helper, `src/config/model-env.ts`); the `AUTOPILOT_LISA_*` names still work when the new one is not set, There is no built-in endpoint or model any more: `scripts/otium.sh` no longer defaults to the university's LISA server and `lisa-pro,lisa-flash`, `doctor` fails with a clear message until `otium init model` has set them, and installing the Hermes profile without a text model stops with the same hint. A missing vision model is allowed: a screenshot is dropped and the agent goes on. `otium init model` writes the new names and removes the old ones from `autopilot.env`. The Hermes profile's provider is named `otium` instead of `lisa` (rewritten on the next `up`). The LISA values remain as a commented example in `examples/autopilot.env`. The name LISA is gone from the code and docs: `src/lisa/` is `src/model-proxy/`, the classes are `ModelController` and `ModelProxy`, the status tool is `get_model_status` (was `get_lisa`), the wait reason is `model-down` (was `lisa-down`), the run summary section and field are "Model endpoint" and `modelProxy`, and the key is `AUTOPILOT_MODEL_KEY` in the Keychain service `otium.model`, the on-demand launchd job `model-proxy`, `scripts/model-key-setup.sh` and `scripts/model-test.py`. Older installs keep working: `otium.lisa` is still read when `otium.model` is not stored, `scripts/otium.sh migrate` copies it, and on-demand install and uninstall remove the old `dev.otium.lisa` job. The record of what passed acceptance still names the model `lisa-pro`.
- **Submitted and needs-you are one transition each** (#133). `src/applying/transitions.ts` holds `markSubmitted` and `markNeedsYou`, the only places a job moves to those states, and the tracker write is private to them, so it cannot drift from the job's state. `flagInStore` is now `markNeedsYou`; the agent's `flag_for_user` tool checks first and then calls it. `apply.ts` is split by what it does: `handout.ts` (the next application and its tab), `submit.ts` (the Submit gate and the proof) and `transitions.ts`; `apply.ts` shrank from 878 to 360 lines and re-exports them. Behaviour is unchanged.
- **Acceptance reads the same job view as the review summary** (#135). `src/pipeline/job-view.ts` joins a run's jobs with their application records; the run summary and the acceptance checker both read it, so a store change breaks one place.
- **No hidden state in the Bundesagentur reader** (#136). The v6-to-v4 fallback is remembered on the run's `HostLimiter` instead of a module-level `WeakSet`.
- **Pipeline server tools in modules** (#132). `src/pipeline/server.ts` shrank from 1,119 to about 170 lines: the tools live in `src/pipeline/tools/` by group (run, discovery, registry, tailoring, applying, LISA), each taking one `ToolDeps` object. The tool list and behaviour are unchanged.
- **Run store split into modules** (#131). The types, row mappers and SQL schema of `src/pipeline/store.ts` moved to `src/pipeline/store/` (`types.ts`, `rows.ts`, `schema.ts`); `store.ts` re-exports them, so no import changed. `RunStore` is split by aggregate into `src/pipeline/store/` (`core`, `run-lookup`, `lifecycle`, `jobs`, `postings`, `applications`, `queue`, `takeover`, `drafts`, `claims`, `registry`, `replies`, `retention`, `usage`, `discovery-log`, `provisional`, `proof`, `removal`); `store.ts` is now a 90-line entry point that builds them, and callers use the module that owns what they need (`store.jobs.moveJob(...)`, `store.applications.claimApplication(...)`); only `close`, `transaction` and `latestRun` stay on `RunStore` (#139).
- **Faster status and history reads** (#131). The live status the dashboard polls counts jobs and reads the applying jobs' last step in two queries instead of loading every job and one application each (about 140 ms to 2 ms on 6,000 jobs); run history counts in SQL; the unproven-applications check no longer queries per row. New indexes on `applications(job_id)`, `job_moves(job_id, state)` and `jobs(job_id, state)`; existing databases get them on the next start.
- **Applying routing without a store** (#133, first slice). `target`, `needsRoute`, the board hold rules and `rewrite` moved from `src/applying/apply.ts` to `src/applying/routing.ts` and take a job, its route and its landing as plain values, so `test/routing.test.ts` checks them with no store or server. Behaviour is unchanged. `test/transitions.test.ts` checks both transitions on an in-memory store with no server or browser.
- **Release notes come from the changelog**. Tagging `vX.Y.Z` creates the GitHub release with that version's section of this file, and `create-otium-v*` tags do the same from `packages/create-otium/CHANGELOG.md`.
- **The tracker is one module and lives in `otium.db`** (#130). Every application row is read and written through
  `src/tracker/tracker.ts` (SQLite in the user data directory), so two processes writing at once no longer lose an update
  and a crash cannot leave a half-written file. An existing `applications/tracker.yml` is imported once and renamed
  `tracker.yml.imported`; `TRACKER.md` and `AUTOPILOT_TRACKER` are gone (`tracker list` and the dashboard show the rows).
  `node src/cv/main.ts tracker ...` works as before.
- **One safe file write** (#134). The vault, the review settings, board sessions, run summaries, the Keep-going state and the
  Hermes profile are all written through `src/files/atomic.ts`: a temporary file beside the target, flushed to disk, then one
  rename, so a crash or a second writer never leaves half a file. The vault stays 0600 from the first byte. The review UI
  keeps the built web app in memory and reloads a file only when a rebuild changes it.

## [0.1.0] - 2026-11-29

### Changed

- **The project is now called Otium** (it was "Job Autopilot"). The command is `./otium` and `scripts/otium.sh`, the
  Hermes profile, skill and MCP server are `otium`, Keychain services are `otium.*` and launchd jobs `dev.otium.*`. The
  `AUTOPILOT_*` environment variables keep their names. On a Mac set up under the old name, run
  `scripts/otium.sh migrate` once: it copies the Keychain secrets, removes the old launchd jobs and moves the Hermes profile.

### Added

- **Keep going**: a loop of live runs with random pauses, on Tonight, until you stop it. It resumes a run the window closed
  on, turns itself off for any other stop, waits for the run window, and backs off after runs that applied to nothing.
- **Fresh collection on every dashboard start**: a run started from the dashboard first fetches the newest collected set; Tonight
  says so while it waits.
- **Rotation across portals**: the next application goes to a different board than the last one when another is waiting.
- **Your own agent** (#109): detects and installs Otium into Claude Code, Codex, Antigravity CLI and OpenCode (macOS, Linux
  and Windows layouts); model and effort per agent; local models with a context check (init, doctor and Settings).
- **Acceptance for any agent** (#110): `acceptance --agent --model --effort`, a result record per run, `acceptance verify` and
  `verified.json`; the morning (solve, answer, approve, hand back) and the same agent resuming.
- **The dashboard** (v2): Tonight, Needs you, Pipeline, Library and answers, History and Settings; start, stop, schedule and resume
  without a terminal; documents and replies.
- **Documentation**: a new README, an architecture overview, a dashboard tour, a FAQ and troubleshooting, CONTRIBUTING, SECURITY
  and a Code of Conduct. The long reference moved to [docs/reference.md](docs/reference.md).

### Changed

- The agent is chosen in Settings and applies to Start, Resume and Apply now. Antigravity CLI is no longer started headless.
- CI runs on pull requests and `main` only, skips docs-only changes and cancels superseded runs. The Collect workflow runs twice a day.
- `.impeccable/` (design-tool files) is no longer tracked and was removed from history.

### Fixed

- An approval or hand-back never releases a job that is already over.
- A completed fake CAPTCHA no longer blocks the browser proxy, so an agent can submit once you solved the check.
- Acceptance: the checker reads every run, the dashboard criterion compares the latest run, a deferred job needs no hand-back.

[Unreleased]: https://github.com/HarshVirani914/otium/compare/v0.9.2...HEAD
[0.9.2]: https://github.com/HarshVirani914/otium/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/HarshVirani914/otium/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/HarshVirani914/otium/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/HarshVirani914/otium/compare/v0.5.0...v0.8.0
[0.5.0]: https://github.com/HarshVirani914/otium/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/HarshVirani914/otium/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/HarshVirani914/otium/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/HarshVirani914/otium/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/HarshVirani914/otium/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/HarshVirani914/otium/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/HarshVirani914/otium/releases/tag/v0.1.0

## Earlier work

The v1 pipeline (discovery, tailoring, overnight gate, applying with runbooks, the review UI, accounts and mail, replies,
pacing, the LISA controller, the Hermes adapter, the mock application site and the first acceptance run) is described in the
v1 spec and the [reference](docs/reference.md).
