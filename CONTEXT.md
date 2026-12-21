# Otium

An overnight pipeline that finds relevant job postings, tailors a CV and cover letter for
each from the user's approved text, applies to them one by one, and leaves what needs the
user for a morning review.

## People and data

**User**:
The one person whose job search the pipeline runs; every fact it writes comes from them.
_Avoid_: Harsh (in generic code and copy), candidate, owner

**User data directory**:
The folder holding everything personal: profile, stories, library, selection config,
applications and tracker. Never part of the repository. At run time the pipeline reads and writes
only its `otium.db`; files there are for a one-time import or an export the user starts.
_Avoid_: Resumes repo, resumes dir, home

**Profile**:
The user's facts: identity, contact, experience, education, skills, availability (where and when
they can work) and form details (address, salutation, salary), kept as versions in `otium.db`. The
only place the facts live; a file is only for a one-time import and an export.
_Avoid_: personal data, settings

**Saved search**:
One named set of what to look for, kept in the profile like a saved search on a job portal: title
keywords, words to leave out, places or remote, job types, levels and how recently posted. Several
can be on; a posting is taken when any one of them takes it. Nothing is assumed about the user: the
user's own searches are the only definition of the roles to find.
_Avoid_: search settings, titles list, role filter

**Base CV**:
A complete, true CV for one role family that the user approved once, kept in `otium.db` with a
stable id on every bullet. The agent drafts it from the profile (every employer, title and date is
copied from there, every bullet names the profile entry it comes from) and the user edits and
approves it. Only an approved version is tailored from; editing one makes a new draft and the
approved version stays in use until the draft is approved.
_Avoid_: master CV, template, story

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

**Story card**:
A structured record of one project, job or course of study, the source every claim
about it must trace back to.
_Avoid_: project summary

**Story**:
One job, project or course of study kept as evidence: its facts, facets and absence list. Every
change is a new version only the user approves.
_Avoid_: evidence record

**Proposed story**:
A story an agent made from a story card, waiting for the user to approve or reject it. A card is
moved once its story is approved.
_Avoid_: draft

**Evidence**:
The stories as the core keeps them, the single facts a letter's claims are traced to.

**Fact**:
One true thing about a story, with an id that stays the same across the story's versions.
_Avoid_: claim (a claim is what a letter says, and rests on facts)

**Qualifier**:
Words that must go with a fact, such as "co-developed" or "in testing"; leaving them out claims
more than is true.

**Facet**:
One way a story can be told, naming the facts it rests on. A suggestion, not a limit.

**Absence list**:
What must never be claimed about a story.

**Evidence strength**:
Whether a skill of the profile is backed by at least one fact or listed only.

**Fact version**:
One version of the profile, as the core keeps it in `otium.db`. Only the user saves one; none is
edited or removed, and every run reads the newest.
_Avoid_: revision, draft

**Plugin**:
What a harness needs to work a run: the skills and the address of the service and of the
browser. It holds no secret and chooses no model.
_Avoid_: package, extension

**Upload rule**:
Which document goes with an application, under which file name the employer sees, and for
which jobs. A rule names an uploaded document or a file built for the job.
_Avoid_: mapping, attachment config

**Library**:
The approved sentences (bullets, summaries, letter blocks) a CV or letter may be built
from, each in English and German.
_Avoid_: snippets, content bank

**Voice sample**:
An approved library sentence read as an example of the user's tone and level of detail. The
writer reads it and never pastes it; the same sentence under several ids is one sample.
_Avoid_: template, style example

**Provisional item**:
A library sentence proposed for one application only, used for it at once and approved or
rejected by the user later.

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

## A run

**Run**:
One pass of the pipeline through its phases, from discovery to reporting.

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
A range of match scores: apply, ask or skip. Only a job in the skip band, missing more must-haves
than tolerated, is skipped at the gate; the others go on unless a check fails.

**Gap tolerance**:
How many must-haves a job may miss and still count as a match.

**Preflight**:
The checks a run passes before it tailors anything: everything later stages need must exist.

**Board**:
A source of postings: an applicant tracking system tenant or a job search.

**Application folder**:
The per-job folder in the user data directory holding the posting, fit, selection and
the built CV and letter.

**Tailoring**:
Writing a job's application folder: fit check, selection, truth check, build, ATS check.
_Avoid_: drafting (the job state is `drafting`; the activity is tailoring)

**Plan**:
What the writer decides before it writes a letter: what the company needs, the facts that answer
each key requirement or the gap, the screener's doubts and one through-line. Kept with the letter.

**Letter checks**:
The rules code runs on a written letter against the facts it was written from: numbers,
qualifiers, skills and tools, stock phrases, the absence list, the claim map. A written CV passes
the same ones except the claim map, and each of its sentences must name facts that exist. Only what
passes them goes out unread.

**Claim map**:
What the writer says each claim of its letter rests on: facts, the profile, the posting, the
company brief or the logistics paragraph. A claim with no such source is **untraced**; a claim
about the company has one only in the posting or the brief.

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
The one file in `src/harnesses/` that describes a coding-agent program (Claude Code, Codex, OpenCode): its program names and, for each of three things it can do, how: answer a prompt (how to start it, where its answer is, how its failures read), hold Otium's plugin (install, remove, whether it connects), and be started headless for a run. A harness may have any of the three. Adding a harness is adding its file. The **custom harness** is the one the user defines in the settings from the terminal. _Avoid_: agent plugin, adapter.

**Writer**, **Judge**, **Mail reader**, **Model role**:
The three model roles: the writer writes the CV and cover letter, the judge checks each claim in
them against its facts and is never the writer's own model, the mail reader picks the confirmation
mail of an application. Each role runs on a harness, `lisa`, `local` or `custom`. As the step that does the checking the judge is
the **verifier**, and what it says of one claim is a **verdict** (not the fit verdict).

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
The agent program a worker runs in: Claude Code, Codex, OpenCode, Hermes.

**Plugin**:
What connects a harness to Otium: the skills and the settings that reach the Otium service.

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
