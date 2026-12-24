# Otium

A pipeline that runs at any time, within caps per rolling 24 hours. It finds relevant job
postings, tailors a CV and cover letter for each from a base CV the user approved and their
profile, and applies to them one by one with no approval per application. A job only the user can
move on waits in **needs you**.

## People and data

**User**:
The one person whose job search the pipeline runs; every fact it writes comes from them.
_Avoid_: Harsh (in generic code and copy), candidate, owner

**User data directory**:
The folder holding everything personal: profile, answers, documents,
applications and tracker. Never part of the repository. At run time the pipeline reads and writes
only its `otium.db`; files there are for a one-time import or an export the user starts.
_Avoid_: Resumes repo, resumes dir, home

**Profile**:
The user's facts: identity, contact, experience, education, skills, availability (where and when
they can work) and form details (address, salutation, salary), kept as versions in `otium.db`. The
only place the facts live; a file is only for a one-time import and an export.
_Avoid_: personal data, settings

**Saved search**:
One named set of what to look for, kept in the profile like a saved search on a job portal: its
**queries**, then title keywords, words to leave out, places or remote, job types, levels and how
recently posted. Several can be on; a posting is taken when any one of them takes it. Its mode says
whether Otium only shows the jobs or also applies to them. One saved from the job list keeps that
list's filters instead, shows exactly the jobs they leave and never applies. Nothing is assumed
about the user: the user's own searches are the only definition of the roles to find.
_Avoid_: search settings, titles list, role filter

**Query**:
What a source is asked for, as typed into a portal's search field. Up to five belong to a saved
search; the rest of the search filters what comes back. One that two searches share is asked once.
_Avoid_: keyword (the words a title is filtered by), search term

**Base CV**:
A complete, true CV for one role family that the user approved once, kept in `otium.db` with a
stable id on every bullet. The agent drafts it from the profile (every employer, title and date is
copied from there, every bullet names the profile entry it comes from) and the user edits and
approves it. Only an approved version is tailored from; editing one makes a new draft and the
approved version stays in use until the draft is approved.
_Avoid_: master CV, template

**Keyword coverage**:
For one job, the skill and tool words the posting asks for and which of them the approved base
backs. Recorded on the job; words the base does not back are left out of the CV and letter.
_Avoid_: ATS score

**Role family**:
A kind of role the user applies for, such as "AI engineer", with the titles its base CV may use as
a headline. One base CV per role family.
_Avoid_: persona, track

**Job type**:
The kind of employment a posting offers: full-time, part-time, working student, internship or
contract. Read from the title. "Working student" is one value among the others, never a default.
_Avoid_: role type (the code still says `roleType`), student role

**Settings**:
Everything the user may change about how Otium works (titles, places, caps, pacing, notifications,
the model, the mailbox, the agent), kept in Otium's own settings store in the user data directory
and changed in the dashboard or with `otium settings`. A value is checked before it is saved. Never
a secret, and read-only for agents.
_Avoid_: config, configuration, config file

**Secret**:
A key or password in the macOS Keychain (the model key, the mailbox password, the vault key, the
pipeline token). Written, never read back, by the dashboard and the CLI: shown only as stored or missing.
_Avoid_: credential, token (for the pipeline token alone)

**Fact version**:
One version of the profile, as the core keeps it in `otium.db`. Only the user saves one; none is
edited or removed, and every run reads the newest.
_Avoid_: revision, draft

**Upload rule**:
Which document goes with an application, under which file name the employer sees, and for
which jobs. A rule names an uploaded document or a file built for the job.
_Avoid_: mapping, attachment config

**Ledger**:
The one record of every job the user has been in touch with, from any run, any source or by
hand, with its stage or status. Every step asks it before spending effort, so no role is worked
on twice.
_Avoid_: history, run history (as a separate store)

**Tracker**:
The user's view of the ledger, not a store of its own: every application, its status after applying (replied,
interview, offer, rejected, ghosted), contacts, notes and follow-ups.
_Avoid_: spreadsheet, log

**Event**:
An appended, never edited record of one change to a job, a run or a setting: who made it (the
dashboard, the CLI or which agent), what changed and why.
_Avoid_: log line, audit entry

## Modules

**Module**:
Search, Tailor or Apply: a part of Otium that is useful with the other two switched off. A module
never uses another one; they hand each other plain records.
_Avoid_: stage (a step of one job), plugin

**Search**:
The module that finds jobs for the saved searches and lists them with their links. It needs no
model, no agent and no base CV.
_Avoid_: discovery, sourcing (the code's older words for it)

**Tailor**:
The module that writes a CV and a cover letter for a posting. It needs a profile, an approved base
CV and a model, and no run, agent or saved search.

**Made documents**:
A CV and letter the user asked for, for a job of the job list or a posting they pasted. Kept in
`tailored/`, apart from the applications; nothing is applied to with them until the user asks.
_Avoid_: draft, application

**Apply**:
The module that fills in and sends one application with given documents, and keeps its proof.

**Asked application**:
An application the user asked for by hand, with an address and documents. It is worked before a
run's jobs, needs no run, is not scored and does not count in a run's number; the ledger, the
boards' caps, the answers and the proof bind it like any other.
_Avoid_: manual application (one the user made themselves and only recorded)

**Autopilot**:
What connects the three modules: it takes the best new jobs through tailoring and applying by
itself, within the user's limits. The only part that knows all three. Off until the user switches
it on.
_Avoid_: orchestrator (its loop in the code)

**Daily number**:
The most applications Autopilot sends in any 24 hours.
_Avoid_: quota, batch size (a run's)

**Daily share**:
The part of the daily number one saved search may use; what it leaves goes to the others in the
evening.

**Practice**:
Autopilot doing everything up to Submit and sending nothing. A practised job is still applied to
once, when practice ends.
_Avoid_: dry run (a run's)

**Job list**:
Every job Search has found, once, with all its links, kept outside any run. A job leaves it when no
source has it any more, when it is closed, or some days after it was last seen. A fact a posting
does not state is unknown there, never guessed.
_Avoid_: pool, postings (a run's own record)

## A run

**Run**:
One batch of work, started by the user or the schedule: it sources postings, picks the best, and
takes each through the stages on its own, so jobs of one run are at different stages at once. Only
the user stops it.
_Avoid_: night, phase

**Posting**:
A job advertisement as a board publishes it.

**Job**:
A posting taken into a run, with its state in that run.
_Avoid_: vacancy, listing

**Source**:
Where postings come from: a portal, the Agentur für Arbeit job search, a company board or a
board the user added.
_Avoid_: feed, provider

**Portal**:
A job site read in the user's logged-in browser at human pace: LinkedIn, XING, StepStone, Indeed.
_Avoid_: job board (for these four)

**Source share**:
The part of a run's batch one source may fill with its best fresh jobs; unfilled slots go to the
best jobs overall.

**Country preset**:
The default sources and source shares for one country, which the user may change.

**Stage**:
One step a job passes through: sourced, scored, selected, checked open, tailored, gated, staged,
applying, applied. A job resumes at the stage where it stopped.
_Avoid_: phase (for a job), step

**Skip**:
The user passing on a job, for good.

**Drop**:
Ending a job for a stated reason, such as a closed posting or an application already made.

**Retry**:
Sending a retrying job on from the stage where it stopped.

**Export**:
The ledger and the events written to a folder of the user's as plain files.

**Cause**:
Something outside a job that its stage failed for, such as a missing documents config; every job
waiting for it goes on once it is fixed.

**Pause**:
A running run handing out no work because the model is unreachable.
_Avoid_: stop (only the user stops a run)

**Hand back**:
Giving a job that needs you back to the pipeline after the user did their part, to go on from the
stage where it stopped.

**Gate**:
The checks a tailored job passes before it is applied to by itself: one that passes goes on to
staging, one that fails waits in needs you with the reasons and is never sent as it is. Nobody
approves a single application.
_Avoid_: approval, queued, released (no job waits for a yes)

**Staging**:
Putting one application's uploads into the job's upload folder, the only files the browser
receives.

**Page kind**:
What a page in the agent's browser is, read from its accessibility snapshot (what the browser
renders, frames included), never from its HTML: a form, a form in a modal, a form in a frame (an
embedded application system's frame counts even unread), Easy Apply, a landing page, a login or a
form showing an error. The route stage records a page as found when its address belongs to an
application system with a runbook, or it is a form, a login, or a LinkedIn posting with Easy Apply only.
_Avoid_: page type, page class

**Proof level**:
How sure the pipeline is that an application went out. Strong: the system's own confirmation
address or page marker, or a confirmation mail after the Submit click from the employer or its
application system that names the job. Medium: confirmation wording, or the job listed as
applied, on the job's own site (the page or one of its frames) with the form gone. Weak: only the
agent says it went through. Only strong and medium make a job applied; a weak one makes it
unconfirmed.

**Open check**:
Confirming that a posting still takes applications before the run spends effort on it.

**Carry-over**:
The jobs a run left unfinished joining the next run's batch at the stage where they stopped.

**Dealbreaker**:
A condition the user sets (work permit, place, language level, enrolment, hours) that rejects a
job outright. Nothing else may reject a job on its own.

**Match score**:
How well a job fits the user, from 0 to 100%, with must-haves weighted most.
_Avoid_: fit score, rating

**Band**:
A range of match scores, named apply, ask and skip in the code; nobody is asked in the middle one. Only a job in the skip band, missing more must-haves
than tolerated, is skipped at the gate; the others go on unless a check fails.

**Gap tolerance**:
How many must-haves a job may miss and still count as a match.

**Preflight**:
The checks a run passes before it tailors anything: everything later stages need must exist.

**Board**:
A source of postings: an applicant tracking system tenant or a job search.

**Application folder**:
The per-job folder in the user data directory holding the posting, fit notes and
the built CV and letter.

**Tailoring**:
Writing a job's application folder: fit check, writing from a base CV, checks, build, ATS check.
Its rules for the agent are the `tailor` skill.
_Avoid_: drafting, applying

**Letter checks**:
The rules code runs on a written CV and letter against what they were written from: numbers,
skills and tools, stock phrases and web addresses. The judge reads what they cannot.

**Company brief**:
What an agent read on a company's own pages for one application: what the company is, what that
means for the role, and specifics a letter can connect the user's evidence to, each with its page.
Nothing in it is about a person, and none of it is evidence about the user.
_Avoid_: company research (the activity, not the record)

**Locked field**:
A job title, employer, degree, school or date on a CV: copied from the profile, never reworded.

**Logistics paragraph**:
The paragraph of a cover letter that code builds from the profile and the posting: start date,
hours, location and availability, and the work permit when the posting asks. Nobody else writes these; the writer may only frame
a **gap**, where the user falls short of the posting.

**Harness definition**:
The one file in `src/harnesses/` that describes a harness: its program names and how it does each of
the three things it may be able to do, which are answering a prompt, holding Otium's plugin and being
started headless for a run. Adding a harness is adding its file. The **custom harness** is the one
the user defines in the settings from the terminal.
_Avoid_: agent plugin, adapter

**Writer**, **Judge**, **Mail reader**, **Model role**:
The three model roles: the writer writes the CV and cover letter, the judge checks each claim in
them against its facts and is never the writer's own model, the mail reader picks the confirmation
mail of an application. Each role runs on a harness, `lisa`, `local` or `custom`.

**Command**:
One action on a run, a job, a source or a setting, the same whether the dashboard, the CLI or an
agent gives it.

**Task**:
Work on one job that needs an agent, created by the pipeline and held by one worker at a time.

**Lease**:
The time a worker holds a task without a word before the task goes back to the queue.

**Worker**:
An agent doing one task the pipeline hands it: follow a job to its form, tailor a job, fill a form.
_Avoid_: controller, orchestrator (the pipeline orchestrates)

**Harness**:
A program that runs a coding agent, such as Claude Code, Codex, OpenCode or Hermes. A worker runs in
one, and a model role may use one.

**Plugin**:
What a harness is given to work a run: the skills and the addresses of the Otium service and of the
browser. It holds no secret and chooses no model.
_Avoid_: package, extension

**Otium service**:
The always-on processes on the Mac: the pipeline, the dashboard and the browser.

**Needs you**:
A job paused on something only the user can do: a CAPTCHA, a login, an unbacked question.
_Avoid_: blocked, flagged (a flag is the reason, not the state)

**Unconfirmed**:
A job whose Submit was clicked but whose proof is weak or missing. The pipeline reads the mailbox
for its confirmation mail for a set time; the mail makes it applied, and without one it goes to the
user. It counts as sent: it is never applied to again and stays in the board's caps.
_Avoid_: pending, maybe applied

**Runbook**:
The per-system instructions for applying through one applicant tracking system.

**Answer bank**:
The user's approved answers to screening questions.

**Vault**:
The encrypted store of portal passwords the agent may type but never read.
