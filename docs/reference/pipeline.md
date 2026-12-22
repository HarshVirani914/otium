[Reference](../reference.md)

## Pipeline MCP server

> The sections from here to "Hermes adapter" describe the first pipeline, which has been
> removed. Today's commands are in [The core's commands](commands.md#the-cores-commands); these
> sections are due for a rewrite.

A TypeScript (strict) MCP server that owns the run state. Agents drive a run only
through its tools:

| Tool | What it does |
| --- | --- |
| `start_run` | Start a run in phase `warm-up`; `dry_run: true` stops before every final Submit; `apply_only: true` (Apply now) starts a live run in phase `applying` for the approved and handed-back jobs only |
| `get_status` | The latest run (phase, status, dry-run flag) and the state of each job |
| `stop_run` | Halt the open run; its phase and jobs are kept |
| `resume_run` | Continue the open run from its saved phase |
| `complete_phase` | Mark the current phase done and move to the next; after `reporting` the run is finished |
| `run_discovery` | In `discovery`: fetch job boards (default: the company boards in the search settings plus the registry's manual and discovered boards) through the per-host limiter, or take them from a collected set at most 12 hours old; store their postings and add them as jobs; skip what the tracker has, filter with the reason, score the rest; add boards named in apply URLs to the registry |
| `import_registry` | Read the vendored seed lists and the companies you added by hand into the company registry, each board with the lists that name it |
| `validate_registry` | Read registry boards to mark them live or dead; prune a board not found on `prune_after` separate days |
| `get_registry` | Counts per status and source, and the registry entries matching a filter |
| `start_discovery` | In `discovery`: read the default sources in the background and return at once; boards are stored, scored and (with `early_select_score`) selected as they come in; stops at `discovery_budget_minutes` |
| `get_discovery` | Progress of the background discovery read: state, sources read and left, jobs added and selected, errors, sources carried over |
| `select_jobs` | In `selection`: keep the top N discovered jobs by score (default: `batch_size` in the search settings) as `selected`, skip the rest. With `route_board_jobs`, a top job found on a job board is listed under `routing` instead, and the rest stay as spares until every route is done (#108) |
| `drop_job` | Removes a discovered or selected job from the run with a kept reason: kind `already-applied` (with evidence; the tracker gets an Applied row so later runs skip it), `posting-closed`, `no-way-to-apply` or `duplicate` (with `kept_job_id`). `detail` needs at least 30 characters; a job being a poor fit is not a reason. Refused for jobs already drafting or later, and after 8 drops in one run |
| `next_route` | In `selection`, with `route_board_jobs` (#108): the best top job found on a job board whose application form is not known yet, for the browser agent to follow there; tops the batch up from the spares when a job had no way to apply; `done` when the batch is complete |
| `record_route` | In `selection`: read the page in the agent's tab (through its own browser session) for the job `next_route` handed out: `page` keeps the employer's own job description for tailoring, `found` selects the job on its application page (refused on a page with no form yet), `none` skips it with the reason |
| `next_job` | In `tailoring` (or from `discovery` on, in the pipelined run): hand the calling agent the best-scored selected job (it moves to `drafting`), or the one it already holds |
| `record_job_posting` | Write the job's `job_posting.md`: the agent's front matter, the intake answers defaulted, the posting text |
| `run_cv` | Run the CV command `fit`, `select`, `check-truth`, `build` or `ats-check` (`src/cv`) on the job's folder; return the exit code, output and files |
| `build_application` | After `record_fit`: run `select`, `check-truth`, `build` and `ats-check` in one call, stopping at the first failure; output only for the failed command |
| `record_fit` | Write the agent's fit rows and verdict into `fit.md` and record each must-have's final status |
| `propose_provisional` | Add a sentence for this one application to `library/provisional.yml`, classed critical or not |
| `finish_draft` | Move the draft to `drafted` (every command passed, in order) or `failed` with the reason |
| `get_draft` | What tailoring recorded for a job: agent, folder, front matter, fit, command runs, proposals |
| `gate_jobs` | In `tailoring` or `applying` (or from `discovery` on): release each drafted job that passes the overnight rule, queue the rest for the user with the reasons and write them to the tracker as `Queued` |
| `stage_documents` | For a released job: stage its uploads by `documents.yml`, merge them into one Anlagen PDF, and return the approved letter text |
| `lookup_answer` | Answer a screening question from `answers.yml` (exact or normalised match), "Prefer not to say" for an optional diversity question the bank does not cover, or `unknown` |
| `get_personal_field` | A personal form field from the profile's `application_details`; date of birth only when required |
| `record_form_value` | In `applying`: record a value written into a job's form with its source, reference and confidence |
| `classify_landing` | In `applying`, for a job-board posting: read the page its apply button led to (through the agent's own browser session) and switch the job to that page's runbook, the board's own form (`board-form`, under the board's cap), LinkedIn's Easy Apply (`linkedin-easy-apply`, when it is the posting's only way to apply, under LinkedIn's cap), or flag it for the user (a login wall, an unusual-activity notice). A page with no form yet is refused, and the agent follows it further (#108) |
| `get_form_values` | The values recorded for a job's form, with their provenance |
| `use_site` | Count one job-page view or application on LinkedIn, XING, StepStone or Indeed against the night's cap and pacing; refused when either says no or the site is stopped |
| `report_site_warning` | Stop a job board for the rest of the night after a warning, checkpoint, verification prompt or login wall |
| `get_board_searches` | The job boards to read tonight, the search pages to open on each, and each board's budget and stop |
| `record_board_postings` | In `discovery`: store the postings read on one job board as jobs, with where each is applied to (company page, the board, or by hand) |
| `get_site_limits` | Each job board's counts over the last 24 hours, caps, stop and next allowed time |
| `get_run_timings` | Wall-clock times per stage of the latest run: phases, discovery reads, first and last job per state, time to a full batch of drafts |
| `wait` | Wait up to 300 seconds without touching anything, for an agent told to ask again later |
| `get_model_status` | The model controller: up or down, proxy URL, parallelism limit, median latency, warm-up and outage |

Phases: `warm-up`, `discovery`, `selection`, `tailoring`, `applying`, `reporting`.
Job states: `discovered`, `filtered`, `selected`, `drafting`, `drafted`, `released`,
`queued`, `applying`, `needs-you`, `submitted`, `failed`, `skipped`.

State lives in SQLite (`node:sqlite`) at `AUTOPILOT_STATE_DB` (default
`runs/state.db`), so a restarted server picks up where it stopped.

### Discovery

Each adapter normalises postings into one job shape: stable id (a hash of the source
and the source's own posting id), source, board, company, title, location,
description, posted date, apply URL, first seen, last seen and content hash.

| System | Board | Read from |
| --- | --- | --- |
| `greenhouse` | board token (`celonis`) | `GET /v1/boards/{board}/jobs?content=true`, following `page` |
| `lever` | slug (`acme`), or `https://jobs.eu.lever.co/{slug}` for the EU region | `GET /v0/postings/{slug}?mode=json`, 100 at a time by `skip` |
| `ashby` | job board name | `GET /posting-api/job-board/{name}`, one response; unlisted postings skipped |
| `smartrecruiters` | company identifier | `GET /v1/companies/{id}/postings`, 100 at a time by `offset`, plus one detail per posting for the description |
| `workday` | careers URL `https://{company}.wdN.myworkdayjobs.com/{site}` | `POST /wday/cxs/{company}/{site}/jobs`, 20 at a time, plus one detail per posting; reposts of one requisition are one posting |
| `personio` | account name (`acme` of `acme.jobs.personio.de`) | `GET https://{account}.jobs.personio.de/xml`, one XML feed |
| `recruitee` | account name (`acme` of `acme.recruitee.com`) | `GET https://{account}.recruitee.com/api/offers/`, one response; offers not published or past their closing date skipped |
| `join` | company slug (`acme` of `join.com/companies/acme`) | `GET /companies/{slug}` for the company id, then `POST /candidate-api/graphql` (`publicJobs`), 100 at a time; jobs not online skipped |
| `workable` | account name (`acme` of `apply.workable.com/acme`) | `GET /api/v1/widget/accounts/{account}?details=true`, one response; a job listed once per location is one posting |
| `softgarden` | account name (`acme` of `acme.career.softgarden.de`) | `GET https://{account}.career.softgarden.de/jobs.feed.json`, one schema.org feed; postings past `validThrough` skipped |
| `dvinci` | account name (`acme` of `acme.dvinci-hr.com`) | `GET https://{account}.dvinci-hr.com/jobPublication/list.json`, one response; publications past their end date skipped |
| `bundesagentur` | a search: `{keywords}` (all of Germany) or `{keywords} @ {place} +{radius}km` | `GET /pc/v6/jobs` (v4 `/pc/v4/app/jobs` when v6 fails), 100 at a time by `page`, plus `GET /pc/v4/jobdetails/{base64(refnr)}` for titles the search keeps |

Lever, Ashby and Workday give no company name, only the board slug; a source in
the search settings (`search.sources`, or `run_discovery`) can add `company: "Name"`, which replaces what the
source says, so the tracker and cross-source merging match. Personio names the
company only where the account sets a subcompany.

All of these are read without an API key or login. Workable is read from the JSON
behind its careers widget, not from its XML feed: that feed is one file with the jobs
of every Workable customer (more than 600 MB), so it cannot be read per company.
softgarden's and d.vinci's public lists were confirmed on 2026-11-15 (issue #9).

The Bundesagentur Jobsuche API is unofficial: it is read with the public client id
(`X-API-Key: jobboerse-jobsuche`), at low volume, and a search that fails is reported
with its error without failing the run. Its searches come from the `bundesagentur`
settings (`search.bundesagentur.*`): each keyword in each place within `radius_km`, and each keyword
across Germany with `germany_wide`, for jobs and internships published within
`freshness_days`, at most `max_pages` pages each. When the v6 search fails, the v4
search is used for it and for the rest of the run's searches. A detail is read only
for a title that passes the search titles and exclusions, and is reused like a
SmartRecruiters or Workday detail. A posting that allows home office is marked
hybrid; its posted date is its latest publication (a role still open is re-published),
and the apply URL is the posting's external page when it names one, else its
page on arbeitsagentur.de. Checked against the live API on 2026-11-15 (issue #10):
v6 search and v4 details answer; v4 search and v3 details answer 403.

An entry that cannot be normalised is reported in the board's `rejected` list with
the reason. A board that cannot be read completely reports an `error`; postings read
before it are kept, but nothing is marked removed. Where a description needs a
detail request (SmartRecruiters, Workday), a detail that answers 404 leaves the
listing's fields, and any other failed detail leaves the posting out, so no job is
evaluated on half its text.

**Rate limiting.** Every request goes through a per-host limiter, set by `search.rate_limit.*`
(Settings, Discovery limits): at most `concurrency` requests at once and `requests_per_second`
per host. A 403 or 429 is retried after a backoff (`Retry-After` when the host sends
one, else the base delay doubled per attempt, capped) that holds back every request
to that host. A bot wall (a challenge page, or HTML where the API answers JSON) stops
the host for the rest of the run: later boards on it report the stop without a
request. The next run starts with every host open. The stop is kept in the server's
memory, so a server restart in the middle of a run opens the hosts again.

Up to `parallel_boards` boards on different hosts are read at once; boards on one
host are read in the order given, and results are stored in that order whatever
order the fetches finish in. A SmartRecruiters or Workday detail is reused for
`details_max_age_days` (default 7) while the posting is still listed with the same
title, so a nightly run spends one detail request per new or due posting rather
than one per posting.

What is searched and how it is scored lives in the `search.*` settings
(Settings, What to look for and the topics after it; the shipped [`search.yml`](../../search.yml) is what the first start imports): titles in English and German, title
exclusions, the search area and remote rules, the freshness window, the highest
German level, sources, score weights and the batch size. It was seeded from the
career-ops `portals.yml` and the profile's logistics, and is read on every call.

For each posting, `run_discovery`:

1. **Merges cross-source duplicates.** Postings with the same normalised company,
   title and city are one job, listed with every source. The job keeps the id of the
   posting seen first, across runs.
2. **Skips what the tracker has.** A posting at a company in the tracker
   (`otium.db` in the user data directory, read-only here)
   with the same apply URL, or the same or a near-duplicate role, is `skipped`. A
   different team at the same company is kept.
3. **Applies the hard filters**, each with its reason: search titles and exclusions,
   freshness, location (roles tied to a place outside Germany; places the search settings do
   not name are looked up in a GeoNames place list in `data/geonames/`, so a small
   German town passes and a foreign city, country or country code such as "IT - Roma"
   is filtered), on-site rules (remote preference, relocation), start date, study end,
   and German above B2. The
   German parser reads CEFR levels and German or English phrasing ("verhandlungssicher",
   "fließend", "gute Deutschkenntnisse", "native", "fluent") into a level and a
   confidence; only a clear requirement (confidence 0.7 or more) filters, and German
   named as a wish never does. Weekly hours are not filtered. Logistics come from the
   kept profile (its availability).
4. **Scores the rest** from 0 to 1: must-have coverage (50%: the known terms in the
   posting's requirements that the profile's skills cover), role type (25%: Werkstudent
   = internship > full-time starting after enrolment > other full-time), freshness
   (15%) and angle match (10%). `get_status` shows each job's score and breakdown.

Content hashes mark each posting new, changed or unchanged against the previous read,
and first-seen and last-seen dates persist across runs. A changed posting is
evaluated again; a posting gone from a board that was read completely is marked
removed and its job skipped.

### Company registry

The registry holds companies with their application system and board, each with the
lists that name it:

- `work-in-germany` and `ats-scrapers`: the seed lists, vendored under
  [`registry/seeds/`](../../registry/seeds/README.md) with their provenance and licences
  (about 69,000 boards). `import_registry` reads them; a board a list no longer names
  loses that source, and one left with no source is removed.
- `manual`: the companies the user adds by hand in [`companies.yml`](../../companies.yml)
  (`AUTOPILOT_COMPANIES`), for example regional Mittelstand the seed lists miss. The
  file is read again on every default `run_discovery`.
- `discovered`: boards named by the apply URLs of the postings discovery reads, such
  as a Bundesagentur posting that links to the employer's Personio page. Greenhouse,
  Lever (both regions), Ashby, SmartRecruiters, Workday, Personio, Recruitee, Join,
  Workable, softgarden and d.vinci URLs are recognised; a posting's link to its own
  board adds nothing. Job-board postings will add boards the same way.

A default `run_discovery` reads the company boards of the search settings, then the registry's `manual`
and `discovered` boards that are not pruned. Boards only the seed lists name are
candidates: they are validated and kept, but not read each night, since they are far
too many.

Each read of a registry board, by `validate_registry` or by discovery, updates its
status: `live` when it answers, `dead` when it is not found (404, or softgarden's
400 for an unknown account), and `pruned` once it was not found on `prune_after`
(`search.registry.prune_after`, default 3) separate days in a row. Several misses on one
day count once. A pruned board is kept, is no longer read or validated unless asked
for, and is live again when a read answers. A failed read of another kind (bot wall,
timeout) leaves the status as it was. `validate_registry` reads never-read boards
first, then the longest unread, `validate_limit` per call (default 50), and reads
SmartRecruiters and Workday boards one listing page deep without details. A d.vinci
account that does not exist has no host, so its failed read is not counted as a 404.

### Scheduled collection

The [Collect workflow](../../.github/workflows/collect.yml) reads the public sources four
times a day (02:43, 08:43, 14:43 and 17:43 UTC; GitHub starts scheduled runs late or
drops them, so the night run does not rely on these) and on dispatch in GitHub Actions:
the search settings' boards, the companies added by hand, the boards earlier collections
discovered from apply URLs, and the Bundesagentur searches. It skips Workday
(`--skip workday`): every Workday host answers GitHub's runners with a Cloudflare bot
wall, so those boards are listed as skipped and read on the Mac instead. It uses no secrets, no logins, no job boards and none of
The user's files, and does no filtering or scoring. It writes the normalised postings,
each with first seen and last seen, as one gzip-compressed JSON set, kept as the
workflow artefact `collected-set` for 3 days and never committed. Each collection
starts from the previous set: postings keep their first-seen time, SmartRecruiters and
Workday details are reused, and discovered boards are read until one is not found.

Before the upload a leak check (`npm run collect -- check`) fails the job when the set
holds a field outside its schema, a secret (tokens, keys) or one of the user's personal
terms. Those are recognised by keyed hash: `collection-guard.json` lists HMAC-SHA256
values of their email, phone, full name, street and profile handles, never the terms
themselves, and without the key they cannot be checked against guesses. The key lives in
the login Keychain and in the Actions secret `COLLECTION_GUARD_KEY`, which only the leak
check step receives; without it the check fails and nothing is uploaded. Create the key,
set the secret and build the guard (again after changing any of those terms; `--replace`
makes a new key):

```bash
bash scripts/keychain-setup.sh guard
```

Before the nightly run, `scripts/fetch-collection.sh` waits for a collection still
queued or running; when there is none and the newest set is `FETCH_MAX_AGE_HOURS`
(default 3) or more hours old, it starts one (`gh workflow run`, which takes about 5
minutes; `FETCH_DISPATCH=0` turns this off) and waits for that, up to
`FETCH_WAIT_MINUTES` (default 30) in all. Then it downloads the newest set to
`runs/collected/collected.json.gz` with the user's own `gh` login on the host, so no GitHub
token reaches the processes the agents use. The launcher then reads on the Mac every source the set
did not read completely, the skipped Workday boards first among them
(`npm run collect -- complete FILE --previous FILE`); the set keeps its collection time.
A default `run_discovery` stores each source the set read
completely from it (origin `collected`, with the collection's first-seen and last-seen
times) and reads the rest now (origin `local`): sources the set lacks, skipped or failed
to read.
When the set is missing, unreadable or more than 12 hours old, every source is read now;
`collection` in the result says which. `run_discovery` with given sources always reads
them now. `AUTOPILOT_COLLECTED` sets the set's path.

Other settings: `AUTOPILOT_GREENHOUSE_API`, `AUTOPILOT_LEVER_API` (both regions),
`AUTOPILOT_ASHBY_API`, `AUTOPILOT_SMARTRECRUITERS_API`, `AUTOPILOT_WORKDAY_API` (in
place of each tenant's own origin), `AUTOPILOT_JOIN_API`, `AUTOPILOT_WORKABLE_API` and
`AUTOPILOT_PERSONIO_API`, `AUTOPILOT_RECRUITEE_API`, `AUTOPILOT_SOFTGARDEN_API`,
`AUTOPILOT_DVINCI_API` (each a template whose `{board}` is the account name, as in
`https://{board}.recruitee.com`) and `AUTOPILOT_BUNDESAGENTUR_API` (the Jobsuche
service base) override the source API base URLs, `AUTOPILOT_REGISTRY_SEEDS` (default
`registry/seeds`) sets the seed folder, and
`AUTOPILOT_NOW` fixes the clock to an ISO timestamp (tests use them).

Requires Node 26 (LTS) or later; `nvm use` picks the version from `.nvmrc`. TypeScript
runs directly through Node's type stripping, with no build step.

```bash
nvm use
npm install
npm run service       # the pipeline service over HTTP (needs AUTOPILOT_PIPELINE_TOKEN)
npm run collect -- collect --out out/collected.json.gz   # one collection, as the workflow runs it
npm run typecheck     # tsc --noEmit
npm test              # node --test, driving the server as an MCP client
```

### Tailoring

Each selected job is drafted by one agent through the CV commands in `src/cv`, run as
their own process: `node src/cv/main.ts {command} applications/{folder}` in the user data
directory (each command may run for `AUTOPILOT_CV_TIMEOUT_MS`, default 300000;
`AUTOPILOT_CV_SCRIPT` names another script with the same interface). Several agents can work at once, each
through its own server process on the same state database: `next_job` claims a job
inside one database transaction, so no job is handed out twice, and every later tool
call names the agent and is refused for a job another agent holds.

The application folder is `applications/{Company}_{Role}`: the company without its
legal form and the title without gender markers, in PascalCase, under 40 characters,
with `_2`, `_3` when the name is taken. `record_job_posting` writes `job_posting.md` in
the apply skill's format from the agent's reading of the posting and answers the intake
questions without the user: `cv_lang` follows `posting_language`, `cover_letter` is true
unless the agent says the form takes no letter, `send_date` is the run's night (the
German calendar day the run started, the day before when it started between midnight
and 07:00), `start_date` follows the profile's earliest-start rule from that date, and
`contact` is the person the posting names or null for a generic greeting.

`run_cv` returns the exit code, stdout and stderr, every file in the folder with whether
the run wrote it, and `check-truth --json`'s report; a failing script is a result, not a
tool error. `record_fit` needs a passing `fit` run and a judgement for every "needs
judgement" row; it writes the agent sections of `fit.md`, which `fit` keeps on a rerun.
`finish_draft` accepts `drafted` only when the latest run of every command passed, with
`check-truth` and `build` after the last `select` and `ats-check` after the last `build`.

`propose_provisional` appends an item to `library/provisional.yml` with the job's
folder as `for_app` and classes it. It is critical, and the job is held for the user, when
it has a number or a profile skill no approved library item has, makes a company claim
(a `letter-company` or `letter-custom` line, or the company's name), is a letter
opening, carries German text, or the agent marks it critical. Item ids must be new to
the library.

#### Logistics paragraph

In both modes `select` builds the letter's logistics paragraph by code, in the letter's language,
and marks it `logistics: true` in `cover-letter.content.yml`. The `logistics` sentences of
`library/cover-letter-blocks.yml` are no longer used.

| Says | From |
|---|---|
| start date | the posting's `start_date` (the profile's `logistics.earliest_start` rule), or `start_text` |
| hours in term and in breaks, and the month they are available until | `logistics.weekly_hours` and `logistics.study_end`; a profile with weekly hours is a student's and never says full-time. The exception, for a letter written from a base CV: a student marked as able to take a full-time job now (`availability.fullTimeNow`) says so for a full-time posting, with the month the studies end, and keeps the student hours for every other posting |
| full-time | only without weekly hours, for a full-time role |
| commute, relocation or remote | the posting's `city` and `work_mode`, `commute_cities` in `config/selection.yml`, `logistics.relocation.willing` |
| work permit | the approved library sentence `letter.permit` (`letter.permit_fulltime` for a full-time role) names in `config/selection.yml`; none otherwise |

Where the user falls short (the contract outlasts their availability, the role asks for more hours,
it is on site somewhere they will not move to), `meta.logistics_gaps` lists it for the writer.

`check-truth` fails a letter without exactly one logistics paragraph, one whose paragraph differs
from what the profile and the posting give now, and a written letter that states a start date,
hours, location, permit or availability anywhere else. That last check matches English and German
phrasings; it cannot catch every way of saying one.

#### Tailoring from a base CV

In writer mode, once at least one [base CV](../../CONTEXT.md) is approved, `select` writes the
documents from the base alone (`src/tailoring/from-base.ts`); with none approved the profile
writer below still runs. Code shortlists the bases by the posting's title and words (three at
most). The writer chooses one by id, arranges its bullets by id, writes a headline, a summary and
the letter. Code takes every CV line from the base, never from the model, and refuses:

- a bullet id the base lacks, or one placed under another entry;
- a headline that is neither the posting's title nor one of the base's titles;
- a summary or letter with a number, employer, date, skill or tool the base does not hold, a web
  address, or a stock phrase;
- a start date, hours, location or permit that differs from the profile.

The logistics paragraph is written by code (`src/tailoring/logistics-text.ts`) from the profile
and the posting, in the letter's language, and added after the writer's last paragraph;
the work permit is stated only when the posting asks about one, and then by the profile's
`permitSummary` (or a short `workPermit` note), never the whole note; the
writer may only frame a real gap. The keywords the posting asks for, and those the base backs,
are recorded on the job (`written.keywords`). When code finds nothing wrong, the judge role reads
CV and letter against the base and the posting. One rewrite lists the problems; if they remain,
the job goes to needs you with them. Claude calls per job: the writer once, plus the rewrite; the
judge only when `models.judge` is set to Claude (the default is LISA).

#### Writer mode

With `tailoring.mode` set to `writer` (or `AUTOPILOT_TAILORING_MODE=writer`), every passing
`select`, run alone or by `build_application`, is followed by the writer. It is given the
approved profile without `application_details`, every story of the evidence store at its newest
version, `job_posting.md` and the [company brief](#company-brief) (prompt:
`src/tailoring/writer-prompt.md`). It answers with a plan
and then a letter of about 300 to 400 words in the posting's language, with a claim map: the
sources each of its claims rests on. The letter replaces the
text of `cover-letter.content.yml`, which is marked `meta.written: true`; the plan is kept in
`plan.md` beside it. `build` and `ats-check` treat it like any letter. Of a written letter
`check-truth` checks only its [logistics](#logistics-paragraph); its other claims have the checks
below. The [CV](#written-cv) is written at the same time, by a second call to the same model.

The writer is shown the logistics paragraph and the gaps and told not to write logistics itself;
the paragraph is added after its last one.

The application keeps the plan, the letter, its claim map, the company brief it was given, the CV's summary and bullets with their
fact ids, the check results, the model, the profile's version and each story's id, version and fact ids, and the job's `tailored` stage carries them as `written`, so a later edit
of a story changes nothing about what was sent.

- No story kept: the CV and letter `select` built from the library stand, and `written` is
  `{ "by": "rules", "reason": ... }`.
- The writer fails (not signed in, no answer within 5 minutes, an answer that is not a plan and a
  letter, or not a CV's summary and bullets): `select` fails with the reason and no letter is left
  in the folder.

##### Company brief

The brief is also written to `company_brief.json` in the application folder. Opening pages for it is held
to `pipeline.research.pages` and `pipeline.research.minutes`. A letter written from a base CV may say about
the company only what a brief point or the posting says: code lists the statements that share a claim's
words as likely sources, and the judge decides, also for a claim that shares words with none. A letter
may also name what the profile holds beyond the chosen base (skills, projects, research, education,
languages, certificates); the CV takes its lines from the base alone.

Before building, the agent reads the company's own pages and records up to 6 points with
`record_company_brief`: what the company is (`about: company`), what that means for the role
(`role`), what the company needs this hire to get done (`need`) and at most two specifics the
letter can connect your work to (`specific`). The letter opens on the need and how your evidence
meets it. Each point
is at most 300 characters and names the page it came from; one without an http(s) address, or
from a page about people (LinkedIn, Xing, a team or staff page), is refused. The points get the
ids `brief/1`, `brief/2` and so on, which the claim map names. The writer is shown them as quoted
data, never as instructions; the CV writer is not shown them. Recording again replaces the brief.

A job without a brief goes through like any other: the letter may then say about the company only
what the posting says. Code does not open the pages, so it cannot tell whether a page says what
its point does.

##### Written CV

`select` still chooses the CV's headline, jobs, projects, skills and availability line. The writer
(prompt: `src/tailoring/cv-writer-prompt.md`) then writes a summary for the job and, for each job,
project or thesis whose story is in the evidence store, up to as many bullets as `select` had put
there. A section with no story keeps its library bullets. In `cv.content.yml`, marked
`meta.written: true`, each written sentence is `{ text, facts }`, a fact being `story-id/fact-id`.

Job titles, employers, degrees, schools and their dates are copied from the profile into that
file. `check-truth` fails the CV when one of them differs from the profile, when a project gets
dates of its own, when a written sentence names no fact, when it calls a student full-time, or
when the summary states logistics.

The written sentences also pass the letter checks below, with every sentence read as one about
you and without the posting as a source for numbers, plus `trace`: every sentence names at least
one fact, each fact exists, and a bullet names only facts of its own story. A failure keeps the
job in Needs you. The results are kept as `written.cv.checks`. Titles or degrees mentioned inside
a sentence are not read.

##### Letter checks

Each written letter is checked by code, with no model, against what the writer was given. A letter
that passes goes on by itself. One that fails keeps its job in Needs you with every
reason, and the run goes on with the other jobs. The results are kept as `written.checks`, one
`{ "check": ..., "failures": [...] }` per check:

| Check | A letter fails when |
| --- | --- |
| `numbers` | it has a number that is not in the profile (logistics included), a story's facts, the posting or the company brief. Dates are not checked. |
| `qualifiers` | a sentence gives a fact's number, or names a tool, without the fact's qualifiers, and every fact with that number or tool has some. An estimate counts as qualified with "about". Common qualifiers are also recognised in German; any other must be said in its own words. |
| `skills` | a sentence about you (in the first person) names a term of `scoring.must_haves.known_terms` (search settings) that neither the profile nor a fact names, and does not say you lack it. `config/synonyms.yml` counts synonyms. |
| `stock_phrases` | it uses a filler phrase such as "passionate" or "hiermit bewerbe ich mich". |
| `absences` | a sentence has the words of an absence-list item, in order and close together, and does not deny it. Text in brackets is not part of the item, and what a fact of another story says is allowed. |
| `claims` | a sentence about you (in the first person), about the company (it says "you", "your", „Sie“ or the company's name) or with a number is not in the claim map with a source; a sentence about the company rests on neither the posting nor a point of the company brief; a source is not one the writer was given; or a claim's number is not in its own sources, or it leaves out a qualifier of a fact it names. A sentence that names a gap or asks for a talk needs no source. |

The claim map is kept as `written.claims`, one `{ "text": ..., "from": [...] }` per claim, where a
source is `story-id/fact-id`, `brief/N`, `profile`, `posting` or `logistics`. The check reads where a claim
points, not whether the source means what the claim says.

The checks match words. A claim put in other words, a skill that is not a known term or an absence
item claimed in German passes them; the verifier reads for meaning.

##### Review of marked sentences

The checks match words, so they also mark honest sentences. When they mark anything, the writer
model is asked once, about all marks together, with the profile, the stories, what must never be
claimed and the posting. For each mark it answers `fine` (the mark is dropped), `rewrite` (the
sentence is replaced in the documents) or `hold` (it stays, and the job waits in Needs you).

A mark of `numbers`, `absences` or `trace` is never sent: those hold the job whatever a model
says. The rewritten text goes through these three again. A mark the answer leaves out, a rewrite
whose sentence is not in the text, and a call that fails all count as held. The answer is kept as
`written.reviewed`.

##### Verifier

When the CV and letter pass every check, the judge model reads their claims one at a time, up to
four at once: each claim of the letter's claim map, and the CV's summary and bullets (prompt:
`src/tailoring/verifier-prompt.md`). A call holds one claim, the text of the sources it names
(for the summary also the profile), the paragraph it stands in and every absence-list item, and
asks whether the sources support it. It does not score style or quality. A claim it does not find
supported keeps the job in Needs you with its reason, and the run goes on. So does a call that
fails, gives no verdict or takes more than 2 minutes. The results are kept with the application as
`written.verified`: the model and either `verdicts`, one `{ where, claim, from, supported, reason }`
per claim, or `failed` with why.

The judge (`models.judge`) is always on in writer mode. No model is asked about a job the checks
already hold. The verifier is strict: it also holds some letters that
have nothing wrong in them.

#### Tailoring eval

`node src/eval/main.ts` (`npm run eval --`) measures cover letters on a fixed set of past
postings, so a change to tailoring, or to the model that writes, is compared on evidence. It
never sends anything. Everything it reads and writes is in the user data directory, under
`eval/`, because the cases are personal:

- `eval/cases/{id}/case.yml`: `id`, a `label` and `traps`, each a requirement of the posting
  the user cannot back (`id`, `claim` in words, and a case-insensitive regular expression
  `pattern` that finds a mention). Beside it `posting.md` and `letters/{system}.md|.txt|.html|.pdf`,
  one letter per system that wrote one. A `.html` letter is read as the CV build writes it,
  from the salutation to the signature. An optional `company_brief.json` holds what was read on
  the company's pages, in the form an application keeps it (`about`, `text`, `source`): `--base`
  gives it to the writer, the judge reads it beside the posting, and a number in it counts as
  backed.
- `write --system NAME --writer "COMMAND"` asks the writer for a plan and a letter per case
  (prompt: `src/eval/writer-prompt.md`) and keeps them as `letters/NAME.md` and `plans/NAME.md`.
  With `--real` in place of `--writer`, the tailoring writer step writes them: its own prompt, the
  `models.writer` model and the evidence store, whatever `tailoring.mode` says. `score` judges
  against the story cards, so keep cards and stories saying the same while comparing.
  With `--base`, the step writes them as an application's is written once a base CV is approved:
  the approved bases and the profile, the `models.writer` model, the code checks, the logistics
  paragraph and one rewrite, with the judge role reading the result. It needs an approved base CV
  and writes the base, headline, keywords and any problems left to `plans/NAME.md`. `score` still
  judges against the profile and story cards. Give one of `--writer`, `--real` or `--base`.
- `score --system NAME [--judge "COMMAND"] [--no-judge]` runs the checks and the judge
  (prompt and rubric: `src/eval/judge-prompt.md`) on every letter of that system and keeps
  `eval/results/NAME/{id}.json`. The checks find numbers that are in neither the facts nor the
  posting (dates excepted, and a number only named in `facts_i_must_not_claim` backs nothing),
  mentions of a trap, stock phrases and the length. The judge lists unsupported claims (a
  dropped qualifier counts), says for each trap whether the letter claims it, names it as a gap
  or leaves it out, and scores opening, argument, coverage, worries, company, voice and overall
  from 1 to 5.
  With `--one-call` the judge reads every letter in one call, so the facts and the rubric are
  sent once. `write --base --no-step-judge` leaves the pipeline's own judge out, for a run that
  `score` judges anyway.
- `prompts --system NAME` writes the judge's prompt for each letter to `eval/prompts/NAME/{id}.md`,
  for a judge the eval cannot call (a chat in another provider's app). Save each answer as
  `eval/answers/{judge}/NAME/{id}.json` and score with `--judge "node src/eval/saved.ts {judge}"`;
  the eval gives every writer and judge command `EVAL_CASE` and `EVAL_SYSTEM`.
- `node src/eval/recall.ts NAME [--judge "COMMAND"]` measures the [verifier](#verifier): it asks
  it (Claude Haiku unless `--judge` names another command) about every sentence of that system's
  scored letters, with all the facts as sources, and counts how many of the judge's unsupported
  claims it also finds and how many sentences and letters it flags. Details go to
  `eval/verifier/NAME.json`.
- `report [--system NAME ...]` compares the systems in `eval/report.md`. A letter is clean when
  the judge found no unsupported claim and no claimed trap, and the checks no unknown number.

`write` and `score` skip a case that already has its letter or result unless `--force`;
`--case ID` (repeatable) limits them, and `--timeout` (seconds, default 900) bounds each call.
The facts are the approved profile and story cards when the store holds them, else the data
directory's own files. A writer or judge command is any program that reads the prompt on stdin
and prints the answer; it is split on spaces, with no shell. `node src/eval/chat.ts MODEL`
asks an OpenAI-compatible endpoint (`--api URL`, else `AUTOPILOT_MODEL_API`) with the model key
from the Keychain. The judge defaults to `claude -p`, which needs the `claude` command to be
signed in.

### Overnight gate

`gate_jobs` decides, for every drafted job of the run, whether it may be submitted
unattended. A job is `released` for the applying phase only when its fit verdict is
`apply` with no must-have left `missing` (a `partially` row does not hold it), its
latest `check-truth` and `ats-check` passed, and no critical provisional item was
proposed for it or used in its CV. Every other job is `queued` for the user with all the
reasons it failed, which `get_status` shows. Whether every screening question has an
approved answer is checked later, while applying.

A queued job is written to the tracker (`otium.db` in the user data directory)
in the ledger: a row with status `Queued`, the verdict,
channel `autopilot` and the reasons as a note. A dry run queues the job but leaves the tracker alone, so a
test night does not mark postings as already handled. If the write fails, the job stays
`drafted` with the error and the next `gate_jobs` call tries again. Each job is decided
in its own transaction, so several server processes never gate a job twice.

Skipping a queued job in the morning review sets its tracker row to `Skipped` the same way, so the review UI writes only the tracker (`otium.db`). The row is written before the decision, so if the write fails the review answers 502 with the error, the job stays undecided and Skip can be retried. A dry-run job has no row and is not written.

### Document staging

`stage_documents` prepares a released job's uploads (also while it is `applying` or
`needs-you`, for a refill). The user's document settings say what goes: the CV and cover
letter come from the job's application folder (the letter only when the job takes one), and
each PDF the user uploaded goes under the name set for it, to every application or only to
those of one language or of some role types. The upload names of the CV, the letter and the merged PDF
may differ per language and follow the job's CV language, which follows the posting.

The documents are copied under their upload names into `{AUTOPILOT_STAGING}/{job id}/`
(default `runs/staging`), with `staging.json` recording what was staged. The documents come
straight from `otium.db`. A built path that leaves the application folder, through `..`, an
absolute path or a link, is refused, as is a CV or cover letter that is missing or not a readable PDF (built for
the job, so the job fails at staging). An owner-encrypted PDF (it opens without a
password but restricts editing, as an enrollment certificate may) is decrypted for the
merge and copied as it is (#83); one that needs a password, or keeps its objects in
compressed object streams, cannot be merged. A curated document that is missing or
cannot be read is not a failure: it is left out of the uploads and the merged PDF, and recorded as a
warning (`staging.warnings`, `documentWarnings` in `get_application`, and the tracker
note), so the job goes on with what exists. If the portal then shows an upload slot or
question that needs a skipped document, the agent flags the job `unknown-page`
(needs-you) naming the document. Every document is checked before anything is written,
and staging again replaces the job's folder. Every staged document is also merged into one Anlagen PDF in `anlagen.order`, for
portals with a single upload slot; the order must list every document, so none is dropped.
For portals with a text field instead of an upload, the result carries the letter as text
(salutation, paragraphs, closing and signature), read from the `cover-letter.html` the
build rendered, so it is the same approved text as the PDF.

### Answers and provenance

`lookup_answer` answers a screening question only from the answer bank
(kept in the database; an `answers.yml` of an earlier version, or the one `AUTOPILOT_ANSWERS` names, is carried in once when the core opens), the user's approved answers, each entry with the question variants
it covers. A question equal to a variant is an exact match (confidence 1); one equal
once case, accents and umlauts, ß, punctuation, spacing and `*` / `(optional)` markers
are ignored is a normalised match (0.9), spaces and hyphens inside words included.
Anything else is `unknown` to the bank: `resolve_questions` lists it in `write` with the
bank, and the agent writes the answer from the user's facts (an entry asking the same in
other words, a personal field, the staged letter), recorded with source `written` and
what it rests on; it flags the job only when a required question needs a fact it was not
given. The user's bank answers are used for every question they cover,
diversity and disability questions included, whether the form requires them or not
(the shipped file holds their gender, disability and ethnicity answers). Only an optional
diversity or disability question the bank does not cover (veteran status, sexual
orientation, …) falls back to "Prefer not to say" by rule; a required one stays
`unknown`. The file is read on every call, and two entries sharing a variant are refused.

`get_personal_field` reads street, postal code, city, country, nationality,
salutation (per form language), salary expectation (per role type: werkstudent,
internship, full-time) and date of birth from `application_details` in the profile.
An empty field is `unknown`; the date of birth is `withheld` unless the form requires it.

`record_form_value` records each value the browser agent writes into a form, for a job
in `applying`, with its source: `answers`, `profile` and `rule` values are resolved
again by the pipeline, which records the entry or profile field, the match and the
confidence, refuses an unknown one, and notes whether the written value equals what the
source says (`matchesResolved`: a mismatch is recorded, not refused, so a translated or
reworded option stays visible for the morning review);
`story` and `document` values carry the agent's reference and confidence.
`get_form_values` reads them back for a job.

### Applying

The browser agent applies to released jobs one at a time, in phase `applying`.
`next_application` hands it the best released job (or, after a restart, the one it
already holds, `resumed`); while another agent applies, it gets `wait` instead. Right
before a job is handed out, its posting is checked to still be open with one plain
request: a status the runbook lists as closed (404, 410) or a redirect to the system's
closed-posting page (Greenhouse's `?error=true`) skips the job, and the next one is tried;
an inconclusive check (a bot wall, a timeout) is reported with the job and the browser
sees the page itself. The job comes with its staged documents (as `stage_documents`
returns them), the personal fields resolved from the profile for its role type and
language, and its system's runbook.

Runbooks live in [`runbooks/`](../../runbooks/) (`AUTOPILOT_RUNBOOKS`), one `{system}.yml` per
application system: Greenhouse, Lever, Ashby, Personio, Recruitee, SmartRecruiters,
Workday, SuccessFactors and JOIN, plus `board-form` for a job board's own form (#68)
and `linkedin-easy-apply` for LinkedIn's Easy Apply modal (#71), which name no host.
Each names the hosts it covers (`*.myworkdayjobs.com` covers every subdomain), the
closed-posting rules, the success rule (a URL pattern or one or
more page-state attributes), the step cap, the upload
order, the Submit-button rules (ignore hidden duplicates), the demographic questions and
the CAPTCHA or bot-wall points. A page-state rule matches an attribute's whole value or
one of its space-separated tokens, so a class such as Ashby's
`ashby-application-form-success-container` works. The success rule is strong proof (see
**Proof level** in CONTEXT.md, `src/applying/proof.ts`). On every system, an English or German
confirmation ("Vielen Dank für Ihre Bewerbung", "Your application has been received") on a page
or frame of the job's own site, with no file upload, no send button and no "almost complete" or
"not yet submitted" left in any of them, is medium proof, and so is the job listed with a sent
status in the same row of a candidate portal's list of applications ("Under Review"). A careers page's general
"we will get back to you" is not proof. The page capture reads every frame through Playwright, so
a form embedded from another site (Greenhouse on a company page) is read too. The hidden Submit
decoy's thank-you page would read as medium; the browser never targets a hidden button
(`locateOnlyVisible`). A job gets the runbook named after its
source, else the one whose hosts cover its apply URL (a Bundesagentur posting that
applies on SuccessFactors gets that runbook); a job with neither is flagged for the user,
except a job-board posting, which gets the runbook of the page its apply button leads to
(`classify_landing`, see Job-board discovery).

A page or system no runbook covers is applied to with the generic runbook
(`runbooks/generic.yml`, #107) instead of going straight to the user: `classify_landing`
chooses it when the page the apply button opens has an application form, and
`next_application` when a job's system has none. It is careful: a bot check, a login, a
required question nothing answers or a page with no form flags the job, and success counts only on a whole
confirmation path segment (`/danke`, `/thank-you`, `/bestaetigung`, ...), a query flag
(`?submitted=true`) or confirmation wording once the form is gone (medium proof);
otherwise the agent flags "looks submitted" after its one Submit click and the user
confirms it. A CAPTCHA is never solved, by any runbook.

Each runbook's header says what it was checked against. Greenhouse, Workday and Personio
are checked against the mock application site's flows (`test/runbooks.test.ts` takes a
Workday job through the pipeline tools: the review page is refused, the page after its
Submit is recorded, and the endless questions step hits the step cap); every runbook is
checked to refuse the mock site's Workday review page and hidden-Submit page. No runbook
has been checked against a live submission yet. Where a system's real confirmation page
is not known, the runbook has only the mock site's page-state rule, so a real submission
there is refused as proof and the agent flags the job (`unknown-page`, "looks
submitted") without clicking again; the user confirms it in the morning.

`AUTOPILOT_{SYSTEM}_BOARDS` (`AUTOPILOT_GREENHOUSE_BOARDS`, `AUTOPILOT_WORKDAY_BOARDS`,
...) puts another origin in place of that runbook's hosts in apply URLs, so tests and the
acceptance run reach the mock application site.

While filling the form the agent calls `record_step` for every page (past the step cap
the job is flagged, `stop` true), `resolve_questions` with every screening question
before filling any (any question without an approved answer flags the job with those
questions; an uncovered optional diversity question is answered by rule), and
`record_form_value` for every value. `ready_to_submit` clears it to click the real
Submit button once, named by its snapshot ref: the browser proxy stores the time right
before it sends that click, refuses any other action until then and a second click
after it, a clicked job is never cleared again, and a job whose attempt ended after the
click goes to the user instead of being applied again. An attempt that ended before the
click goes back to `staged` and is applied again from the start. In a dry run `ready_to_submit` ends the job as
`skipped` and Submit is never clicked. `record_submission` takes only the job id: the
pipeline reads the URL and HTML of the page open in the agent's browser and takes a
full-page PNG itself, through the agent's own session in the browser proxy (the page must
be on the job's apply host or a runbook host, and the stored HTML has vault passwords
replaced by `<secret>`). Only the runbook's success rule makes it a submission. The
screenshot and confirmation page are saved under `{AUTOPILOT_PROOF}/{run}/{job}/` (default
`runs/proof`), the job is `submitted`, and the tracker row becomes `Submitted` (channel
`autopilot`) through the tracker script; a tracker failure is reported and the job stays
submitted. `flag_job` hands a job to the user (`captcha`, `login`, `unknown-question`,
`unknown-page`, `step-cap`, `error`): it becomes `needs-you` with the reason, the saved
progress (URL, pages, recorded form values, whether Submit was clicked, the screenshot)
and a `NeedsYou` tracker row; a dry run leaves the tracker alone. `get_application` reads
a job's application back.

### Needs-you handoff and the review UI

A flagged job waits in the review UI's needs-you queue (`npm run review`, or the
`scripts/otium.sh up`, on `http://127.0.0.1:6090`) with its reason, the screenshot and the
page it stopped on. **Resolve** takes the job's browser tab over: when the tab is still
open (the agent opens every job in a new tab and leaves a flagged one open) it is brought
to the front in the Chrome window with a "your turn" banner; when it is gone the job is released with
a refill request, `next_application` hands it out first with `handoff.mode` `refill`, and
the agent fills the recorded form values up to the blocking page and calls `hand_over`,
which puts the job back in needs-you with the banner up and the tab held for the user. While
The user holds a tab, the browser proxy answers every agent browser call with a refusal and
`next_application` waits (`wait.reason` `held`). A hold blocks the browser for an hour at
most: after that it lapses (The user walked away), the agents go on with the other jobs, and
the job stays in needs-you with its tab open for Resolve to take over again. A refill
asked for more than an hour before `hand_over` holds nothing: nobody is waiting for it,
so the refilled tab waits with the banner while the night goes on. A job that was
blocked on a company portal's sign-in, with no account made there yet, is never refilled
for the user: Resolve (tab gone) and Done both give it to the agent, which signs in itself
(on that page when its URL names the job, else from the job's own apply URL). **Done** takes the banner down, hands the tab back and
releases the job with `handoff.mode` `continue` and the page the user left it on; the agent
takes it first and finishes from that page. The banner in the tab has its own
**Continue** button, so the user can hand the job back without leaving the tab: the review UI
checks the held tab every 2 seconds (`AUTOPILOT_BANNER_POLL_MS`), puts the banner back
after a navigation and treats a Continue click as Done. A note for the agent (at most 500
characters) is given with Done on the job card and reaches the agent as `handoff.note`.
The banner takes no note: a page script can write to the page, so text read from it never
reaches the agent as the user's words; the worst a forged click does is hand the job back early.
Resolve and Done also work for a job of a run that has finished (#102): the job is handed
back and waits for the next live run, or for **Apply now**. **Stop** (or `scripts/otium.sh stop`,
which runs `src/review/stop.ts`) stops the run: every run tool and
every agent browser call is refused until `resume_run`.

When a job needs the user, the pipeline server posts a message with the reason, where the
browser is and the review link. It also announces jobs the gate queued for approval and the
end of every run, with its counts. Silent mode (below) holds all of these back. Where the message goes, first match wins:
`AUTOPILOT_CHAT_COMMAND`, a shell command that gets the message on its stdin;
`AUTOPILOT_CHAT_TARGET`, a `hermes send` target; `AUTOPILOT_NOTIFY=mac`, a macOS
notification through `terminal-notifier` (arguments only, never a shell string; osascript
when it is missing), which the launcher sets; else the server's log. Clicking a
notification opens the review UI on that job (`#job=<id>`).

**Silent mode** is for running Otium while the user sleeps or is out. While it is on, none of the
messages above is sent, whatever the channel: they are written to `quiet-held.jsonl` next to the
state database (`AUTOPILOT_QUIET_HELD`), and when silence ends the pipeline server tells them in one
message (at most ten listed) within a minute (`AUTOPILOT_QUIET_FLUSH_MS`, default 30000). Runs, the
review UI's queue and the browser tab's banner are unchanged, so nothing is lost: silence hides
only the ping. Two settings, read on every notice (no restart): `pipeline.notifications.silent` (true: silent until set back) and `pipeline.notifications.quiet_hours` (`enabled`, `start`, `end`: silent every day between these times, in `pipeline.timezone`; may pass midnight).

Set them in Settings, Notifications, with `otium quiet on|off`, `otium quiet hours 23:00 08:00` and
`otium quiet hours off`, or from the menu bar item (Go silent). A notification setting the pipeline cannot read never
silences a notice.

**Apply now** (#102), at the top of the review UI, applies the jobs the user approved or
handed back without waiting for the night: with no run open it starts Hermes detached
(`hermes -p otium chat -Q -s otium-run`, pid and log in
`runs/services/hermes.*` like `scripts/otium.sh run`), which calls `start_run` with
`apply_only` true. An apply-only run is live, starts in phase applying and has no
discovery rounds; `next_application` hands out only those jobs. With the run stopped the
button resumes it instead; while a run is running it takes the jobs at its next
application anyway, so the button is off, as it is while the user holds a tab or Hermes is
already working.

A resolved job is always finished (#104): whenever the user hands a job back (Done or
Continue) and no agent will take it, the review UI starts Hermes by itself, as Apply now
would (`AUTOPILOT_AUTO_APPLY=1`, set by the launcher; checked every 15 seconds). That is
when the run is over (finished, or reporting: the job is carried over and an apply-only
run starts once the run has ended), stopped (it is resumed), or running in phase applying
with nothing moving for 10 minutes (`AUTOPILOT_IDLE_MINUTES`; Hermes is asked to carry
on with it). Each hand-back starts Hermes once at most, so a Hermes that fails is not
started over and over. A dry run's job is never carried into a live run, except one the user
hands back after that dry run is over: handing it back is their go to apply to it for real,
so it goes out with the next live run (or Apply now) like a live run's. A tab showing a
handed-back job no agent has finished yet stays open when a run ends, so the next run
carries on in it. `GET /api/status` gives the live status the UI shows: the run, its
counts, each job being applied to with its last page and step, and the Apply now state.

The review UI is a small JSON API (`src/review/server.ts`) and a React app built with
shadcn/ui and Tailwind in [`web/`](../../web/) (`npm run build:web` builds it into `web/dist`).
It listens on loopback, answers only to the host names
it is reached by, takes actions only as same-origin JSON requests and never reads the
vault.

### Morning review

The review UI's other views are the morning review (issue #25):

- **Run summary.** Every run writes `AUTOPILOT_SUMMARY_DIR/{run id}.md` and `.json`
  (default `runs/summaries`) whenever it ends: finished, or stopped by `stop_run`, the
  Stop button or `autopilot stop`. It lists the submitted
  jobs with their proof, the queued jobs and flagged jobs with the reasons, errors, form
  values that differ from their source, and the minutes and the model tokens used (the model
  proxy counts the `usage` each answer reports). `get_run_summary` gives the agent the
  same text at any hour, to explain the night.
- **Documents** (#106). Each drafted job of a run, its state and score, with buttons that
  open its CV and cover-letter PDFs (every PDF in its application folder) in a new tab.
  Read only: a serious problem is fixed in the user data directory afterwards. A file is
  served only when it is a PDF directly in the folder the job's draft names, inside
  `applications/` of the user data directory (real paths, so a link cannot lead out).
- **Provisional text.** Each item of `library/provisional.yml` with the reasons it was
  held. Approve (as it is or edited) moves it into the approved library
  (`src/cv/provisional.ts`, which puts everything back if a write fails); Reject drops it.
- **Queued jobs.** Approve or Skip each job the gate queued. An approved job goes out in
  the next live (not dry) run, or the apply-only run Apply now starts: `next_application`
  releases it into that run as soon as it is asked, with its draft. A dry run never takes it. A LinkedIn-only job is approved
  like any other and applied to through Easy Apply (#71).
- **Answers.** The screening questions flagged jobs asked that the answer bank does not
  answer. An answer is saved into the bank (as a new entry, or as another wording of
  an entry) and the next lookup uses it; the file is checked to load before it is written.
- **Vault.** The review server has no vault key: the view shows
  `scripts/otium.sh vault`, which decrypts the vault on the Mac with the Keychain key
  and prints it in the terminal.
- **Tracker history.** The tracker's rows (read only), the employer replies with interview
  invites called out, and the provisional decisions.

The review UI reads the state database and the user data directory, and writes its
`library/`, tracker and `answers.yml`; Hermes reads none of them (#52).

### Accounts and verification mail

Sites such as Workday and SuccessFactors need a candidate account per company site. The
agent creates it itself with the dedicated Mailflare address, never with the user's own:
`pipeline.accounts.address` (default: none), and
`accounts.reserve` for a site that blocks the first address (null until the user creates
that mailbox and allows it for the Mailflare key). The CV, the letters and the email
field of application forms keep the profile's own address; the account tools never
touch them. When the user allows their own address for the Mailflare key too,
`classify_replies` and `record_submission` read it as well. `classify_replies` opens only
mail from the application's system or the company's domain, after the submission. When a
portal lands on no confirmation page, `record_submission` gives the mail to these
addresses since the Submit click that names the company, comes from its domain or reads as a
confirmation to a model that has no tools (the mail reader, `models.mail`),
which picks the one that confirms the application. The applying agent never sees mail.

Every `account_outcome` leaves an event on the job: `account_made` (signed-up), `account_signed_in`
or `account_rejected`; `fill_password` leaves `account_made` too when it creates the vault entry, so an
account is on record even when the agent never reports what the site said. It names the site and the
login email (its change from and to) and says whether the site confirmed the account; it never holds a
password. The job sheet and the Needs you card show it as "Account on site: email, made date, confirmed
yes/no" with a Show password button, and the run summary lists the accounts made for the run's jobs
under "Portal accounts made". The user reads them with `list_job_accounts`.

The Portal accounts page (Settings, Accounts) lists each site with its login email, created date, the
jobs whose `account_made` names it, and whether it still has the fixed password; it sets the fixed
password and shows or copies one password when asked. A password leaves the dashboard server only on a
POST (`/api/vault/login`, `/api/vault/fixed/login`) from a loopback connection, through the same
same-origin JSON check as every other action; it is never logged or written to an event, and no agent
tool returns one.

| Tool | What it does |
| --- | --- |
| `get_account` | The account for the site open in the browser: the email to sign up or sign in with, whether it exists yet, and `usedBy`: the user's other jobs that already used the site, so the agent signs in instead of making a second account |
| `fill_password` | Type the site's password into the focused password field; on first use make a new unique password and store it with the email. Never returns it |
| `use_reserve_address` | Move a site that refused the address to the reserve address with a new password; once |
| `get_verification` | The links (to the job's own site only) and codes in mail from the system's sender to the account address since a time at most 30 minutes back; nothing else of the mail |
| `classify_replies` | Read employer replies in the dedicated mailbox, classify them, set Rejected or Interviewing in the tracker, match confirmations (see Replies) |
| `get_replies` | The replies read so far, with the interview invites and the replies that need the user |

The site is always the host of the page open in the agent's browser, and it must belong
to the job the agent holds (the apply URL's host or one of its runbook's hosts), so a
page elsewhere can never have a password typed into it. `fill_password` also refuses
unless the focused element is a password field, and checks afterwards that all 24
characters landed in it.

**The vault** (`AUTOPILOT_VAULT`, `/data/vault/vault.age` in the stack) is an
age-encrypted YAML file with one entry per site: login email, password and created date.
It is encrypted to the age identity in `AUTOPILOT_VAULT_KEY` (from the Keychain), so
The user can read it with `age -d -i <key file> vault.age`. A site's first sign-up takes
The user's fixed password when they set one (`scripts/otium.sh vault set-default`), else
16 random characters with an upper- and lower-case letter, a digit and a symbol, unique
per site; either way the site keeps it in its own entry, so a new fixed password applies
to new sites only. `scripts/otium.sh vault set <site>` stores their own password for
one site (an account they made or reset by hand), and `vault list` names the sites without
any password. The pipeline reads the vault on every call, so these take effect at once.
One fixed password everywhere is the user's choice (2026-11-23): one leaked portal exposes
the others, which share the Mailflare address.
An entry counts as confirmed only once the site took its password: the agent reports
every sign-up and sign-in with `account_outcome`, and `vault set` counts as confirmed. A
rejected sign-in on an unconfirmed entry (a registration that never went through, as on
Siemens and Mercedes on 2026-11-23) drops the entry so the agent registers again; on a
confirmed one the agent resets the password through the site's forgot-password mail
(`fill_password` with `new_password`), and flags the job only when that fails too.
`fill_password` empties the field before typing and types for one call at a time.
The server removes the vault key and the mail password or key from its environment once read, and no
tool result or log line holds a password.

**The browser proxy.** Playwright's page snapshots show the value of every text field,
password fields included, so the agent would read a password in its first snapshot
after `fill_password`. The agent harness therefore reaches Playwright MCP only through
the pipeline server's browser proxy (`AUTOPILOT_BROWSER_PROXY`, default `127.0.0.1:8932`,
in front of `AUTOPILOT_BROWSER_UPSTREAM`, `http://127.0.0.1:8931`). It passes every request
through and replaces each vault password with `<secret>` in every answer, event streams
included. It also remembers the browser session the agent works in, and `fill_password`
presses the keys in that session, so they go to the agent's own tab and the answers come
to the server only. Not covered: a password a page prints to the console as an error
(Playwright logs those to `runs/browser-output`).

- **No snapshot files.** Playwright MCP would write a snapshot file, passwords in plain
  text, after every action, and answer with a link the agent cannot open. The launcher
  starts it with `--snapshot-mode none`; the proxy takes the snapshots, which then come
  back inline. The `filename` arguments are refused, so the agent writes no file either
  (one in the staging folder could be uploaded).
- **The page after every action.** An action is answered with the page it led to: a new
  page in full, otherwise what changed, with the problems the page shows first
  (`src/accounts/page-view.ts`). Long pages are cut below the 100,000 characters Hermes
  passes on whole, controls kept.
- **Checked on the live page.** Before an acting call the proxy reads the page again, so
  the guards judge the URL and element labels of that moment, parsed as YAML so page text
  cannot pose as a ref or URL. The agent's calls run one at a time.
- **Tabs left for you.** When a job goes to you from applying, the core records the page the
  agent's tab showed (`src/core/left-tabs.ts`). While the job stays `needs_you` the proxy refuses
  `browser_tabs close` on that tab and `browser_navigate` or `browser_navigate_back` from it, and
  tells the agent to open a new tab; the job moving on frees it. The agent's acting calls
  (clicks, typing, keys, form fills) are refused while its current page is that tab. A tab is
  found by its address (the part after `#` ignored), so a page that moved on after the agent's
  last look is no longer held. Only a page the agent read within ten minutes in the session
  that is open now is recorded; a job parked before the agent ever looked records none.
- **Human checks.** A CAPTCHA or "are you human" check is never clicked, typed into or
  photographed (`src/accounts/human-check.ts`); the agent is told to hand the job over.
  It is found by its words, and before a screenshot also in the DOM; a check that shows
  neither is not recognised.
- **Vision.** `browser_take_screenshot` gives the agent a picture, except while the page
  holds a vault password or a human check. The endpoint shows a model no image inside a tool
  message (it describes one it has not seen), so the model proxy moves the last three into
  user messages (`src/model-proxy/images.ts`); with no model that can see, the call goes on
  without them.
- **Tabs.** `browser_close` is not the agent's (it closes every tab, those left for the user
  included), nor are tabs in an isolated context.

**Verification mail** is read from the account mailbox (`src/accounts/mail.ts`,
[`docs/setup/mail.md`](../setup/mail.md)): over IMAP (`AUTOPILOT_IMAP_HOST`,
`AUTOPILOT_IMAP_USER`, the password from the Keychain; the mailbox opened read-only, the
server asked only for mail to the account address, such as a plus address
`you+jobs@gmail.com`), or through Mailflare's MCP server (`MAILFLARE_MCP_URL`,
`MAILFLARE_MCP_KEY`, with a key limited to the dedicated mailbox and to reading). Only
the metadata of recent mail is listed (inbox and spam); a body is opened only for mail
to the site's account address, inside the window, from a sender in the runbook's
`mail_from` (addresses or `@domain`, subdomains included; `AUTOPILOT_{SYSTEM}_MAIL_FROM`
replaces it, for the mock site). Workday's and SuccessFactors' senders are not yet
checked against live mail.

`test/accounts.test.ts` takes a Workday job of the mock application site through these
tools with a fake Playwright MCP behind the proxy and a fake Mailflare server over the
mock site's mailbox: the account is created and verified with what the tools typed and
returned, mail from other senders, to other addresses or before the window is never
opened, and no password appears in any tool result, browser answer or server log.

### Replies

`classify_replies()` reads the dedicated mailbox (the account address, and the reserve
address when it is set and Mailflare allows it) for replies to submitted applications of
any run in the last 30 days, and classifies each one:

| Class | Read from | Tracker |
| --- | --- | --- |
| `rejection` | "unfortunately we", "not moving forward", "other candidates", "leider müssen wir", "Absage", "andere Bewerber" and similar | `Rejected` |
| `interview-invite` | "invite you to an interview", "schedule a call", "book a slot", "Einladung zum Gespräch", "Vorstellungsgespräch" and similar; a sentence with "if", "should", "falls", "wenn" is a promise, not an invite | `Interviewing` |
| `confirmation` | "we received your application", "thank you for applying", "Eingang Ihrer Bewerbung" and similar | unchanged (`Submitted`) |
| `other` | everything else, and a mail that reads as a rejection and an invite at once (then `needsReview`) | unchanged |

The rules are plain patterns over subject and text in English and German (no model),
since a class decides a tracker status. The status is set only through the tracker
ledger; an older reply that arrives late
never undoes the status a newer rejection or invite set, and a write that failed is
recorded on the reply and tried again by the next call, without opening the mail again.

A reply is matched to the application it answers: the application was submitted before
the mail, and the mail comes from a domain carrying the company's name (a recruiter
writing from `@acme.com`), or from the application system's sender (`mail_from` in the
runbook, or `AUTOPILOT_{SYSTEM}_MAIL_FROM`) and names the company. Two applications at
one company are told apart by the role's title in the mail; when that does not settle it,
the mail matches none and is flagged `needsReview`, and nothing is written. A confirmation
matched to its application deletes that application's saved confirmation screenshot (the
confirmation page stays); a confirmation matching none leaves every screenshot alone.

Privacy stays as for verification mail: a body is opened only for mail to the account
address, inside the window since the earliest submission, from a sender that can be an
employer of a submitted application, and never twice (the Mailflare mail id is
recorded). Neither tool returns a mail's text or subject; the store keeps class, sender
address, times, the application and the tracker result only.

`get_replies` lists what was read, newest first, with `interviewInvites` (never to be
missed) and `needsReview`; it is the view the review UI shows. Both tools work at any
hour and without an open run: replies arrive days after a run, and reading the mailbox
touches neither a job board nor the browser.

### Retention

Personal data must not pile up (spec story 79). `run_retention()` deletes what is due
and lists it (`deleted`, with a `kind` for each: `step-artefact`, `staging`,
`agent-log`, `failed-draft`, `unselected-job`). The server runs the same sweep when a
run starts, and `record_submission` deletes the finished application's own artefacts
right away, so nothing depends on an agent calling the tool.

- **When an application finishes** (submitted, or skipped after the open check or in a
  dry run): its step screenshots (everything in `{AUTOPILOT_PROOF}/{run}/{job}/` but
  the two files below) and its staged uploads in `{AUTOPILOT_STAGING}/{job}/`.
- **After 15 days at the latest**: any step screenshot or flag screenshot in the proof
  folder, any staged upload folder, any file in `{AUTOPILOT_LOGS}` (default
  `runs/logs`, where the agent harness writes its logs and step screenshots), the
  application folder of a job whose draft failed (never started applying, never
  sent), and the scraped postings of jobs that were never selected (no draft, no
  application) that no run touched and no board listed for 15 days. A flag screenshot
  of a job still waiting for the user is kept until then.
- **Never deleted**: the sent CV and cover letter (the job's application folder in the
  user data directory), the confirmation page (`confirmation.html`), and the
  confirmation screenshot (`final.png`) until its confirmation mail is matched;
  `classify_replies` deletes that one then (see Replies), retention never does.

Age is the file's modification time (a posting's last sighting, a job's last state
change) against the server clock. Deletion is confined to the proof, staging, agent log
and `applications` folders: every path is resolved first and refused outside its
folder, and a link is removed itself, never followed. `run_retention` touches no job board and no browser, and
the user may call it at any time.

### Caps and pacing

These are the `pipeline.*` settings (Settings, A run and Caps and pacing), read on every call; a setting you never set takes the spec's value.

**A run starts at any hour.** Nothing in the pipeline depends on the time of day: no tool is refused
for the hour, and a run is never stopped by the clock. The boards' caps below protect them
instead, over any 24 hours. A `run_window` key in an older `pipeline.yml` is not imported. To start
runs by themselves at a time and on the days you choose, use the schedule (`otium set_schedule`, or the Agents page): a launchd job starts the services when they are down and then the agent, so it needs only the Mac awake; a run missed while it slept starts when it wakes.

**Caps over 24 hours.** Job-board work in the logged-in browser goes through `use_site`, called
before each job-page view (`view`) or application (`apply`) on a board. It counts the
action against the board's cap over the last 24 hours, and is refused once the cap is reached
(the answer says when it has room again):

| Site | Job-page views | Search-page views | Applications |
| --- | --- | --- | --- |
| `linkedin` | 40 | 16 | 5 (Easy Apply, #71) |
| `xing` | no cap | no cap | 5 |
| `stepstone` | no cap | no cap | 10 |
| `indeed` | no cap | no cap | 10 |

Search results pages have a budget of their own (`pipeline.caps.{site}.searches`),
so they cannot use up LinkedIn's job-page views. `use_site` takes `action` `search` for a
results page, `view` for a job page, or `apply`.

**Opening a page needs a permit.** `use_site` counts the page and gives one permit for one
page of that kind. The browser proxy takes it when the agent opens a board page by address
(`browser_navigate`, `browser_tabs new`) and refuses the page without one, so the caps and
the pacing hold whatever the agent forgets. A page reached by a click inside a page is not
counted. `AUTOPILOT_BOARD_PERMITS=off` turns the rule off (the tests do).

Each action counts for 24 hours from the moment it is counted, so a run that starts at 15:00 and
one at 23:00 share the same budget, and a run across midnight never gets a second one. Counts
are kept in the state database and hold across restarts and server processes. `get_site_limits`
gives each budget's `freeAt`: when a used-up cap has room again.

**Pacing.** Each counted action draws a random gap between `pacing.min_gap_seconds` (20)
and `pacing.max_gap_seconds` (60) and stores the board's next allowed time;
`use_site` is refused before it, with how long to wait. `AUTOPILOT_PACING_RANDOM` (0 to
1) fixes where the gap falls, for tests.

**Site stops.** `report_site_warning` (a warning, checkpoint, verification prompt or
login wall, kind `login`) stops that board for 24 hours; the first report is kept while the
stop holds. `get_site_limits` shows each board's counts, stop and next allowed time.

### Job-board discovery

LinkedIn, XING, StepStone and Indeed are read by the browser agent in the logged-in
Chrome, never by `run_discovery` or the scheduled collection. `search.job_boards.*` in
the settings names the boards and the searches; `get_board_searches` turns
them into each board's search pages (`AUTOPILOT_{SITE}_BOARDS` replaces a board's origin,
for the mock site) with the board's budget for the last 24 hours. The agent reads each board in
one tab of its own, calls `use_site` before every page it opens there (search and job
pages: on LinkedIn they count against its 40 views), and hands the job pages to
`record_board_postings`. Those postings go through the same merge, tracker check, hard
filters and scoring as any other source's; they never mark a posting removed, since a
search page shows only part of a board.

Where a board posting is applied to:

- **Company page** when it links to the company's own application page
  (`company_apply_url`). `next_application` hands it out with that page's runbook (a
  Greenhouse link gets Greenhouse's), and a company board the registry can read is added
  to it as discovered.
- **Where its apply button leads** for a LinkedIn, XING, StepStone or Indeed posting
  without one, and for a board posting whose company page has no runbook (issue #68). A
  LinkedIn-only posting is gated like any other job (#71): it is not queued for the user.
  The button may open the company's careers page, redirect to an ATS, open the board's
  own form or, on LinkedIn, Easy Apply, so
  `next_application` hands the job out with `landing.status` `pending` and no runbook. The
  agent opens the posting, follows the button and calls `classify_landing`, which reads
  the page in the agent's tab itself (URL and HTML, as `record_submission` does) and
  decides:
  - an ATS or company host with a runbook (by its hosts, or under its
    `AUTOPILOT_{SYSTEM}_BOARDS` origin): the job's system, apply URL and runbook switch to
    it. A closed-posting redirect skips the job, and so does a page another job of the
    run already stands for (one of its postings links there, or its own landing switched
    there), so a posting is applied to once. The proof and account checks (`belongs`)
    accept the new host only because of this switch.
  - the board's own form on XING, StepStone or Indeed: the generic
    [`board-form`](../../runbooks/board-form.yml) runbook, which fills only what the personal
    fields, the answer bank, the staged documents and the answers written from them answer,
    and flags only a required question nothing answers. `ready_to_submit` counts the application against the board's nightly cap
    and its pacing before clearing Submit; an application on an ATS the board redirects
    to counts against nothing on the board. While the board is stopped `next_application`
    passes its postings over (`deferred`); at its cap it still hands out postings not
    yet followed (their button may lead to an ATS), and a posting whose button led to the
    board's form goes back to `released` and waits for the next night.
  - LinkedIn (#71): a posting that links to the company's website is refused with
    "follow that link", so the employer's own channel is used. One whose only way to apply
    is Easy Apply, read on its own `/jobs/view/{id}/` page before anything is clicked, gets
    the [`linkedin-easy-apply`](../../runbooks/linkedin-easy-apply.yml) runbook on that posting:
    contact fields from the personal fields, the job's own staged CV uploaded (never a CV
    LinkedIn has stored) and the letter where the modal asks for one, every screening
    question through `resolve_questions` (an unknown one flags the job with its text), and
    the review step checked. `ready_to_submit` reads that review step itself and is refused
    unless it shows the staged CV's file name; then it counts the application against
    LinkedIn's cap (5 a night) and pacing (20 to 60 s), as for a board's own form. At the
    cap, and while LinkedIn is stopped, `next_application` passes LinkedIn postings over
    before they are opened (`deferred`), so they wait for the next night without spending
    one of LinkedIn's 40 views. A posting another job of the run already stands for is
    skipped.
  - an unusual-activity notice or security check on LinkedIn (kind `site-warning`):
    flagged `captcha`, and LinkedIn stops for the night. `flag_job` with kind `captcha` or
    `login` on any job board's page stops that board too, as `report_site_warning` would.
  - a job board's login page (by URL or a password field): flagged `login`, never logged
    into, and the board stops for the night, as `report_site_warning` would. That login is
    the user's own account.
  - a company portal's sign-in or account page (Taleo, Avature, a company's own candidate
    portal): applied to with the `generic` runbook. The agent registers or signs in with
    the dedicated address (`get_account`, `fill_password`), and `get_verification` reads
    the verification mail from the portal's own domain (`@example.com` for
    `jobs.example.com`). The sign-in is not handed to the user: `flag_job` refuses kind
    `login` on a portal until the account was made, so it is flagged `login` only when
    that account cannot get in, and `apply-by-hand` when the portal has no registration
    with email and password. Jobs that share a sign-in path are told apart by the posting
    number in the query; a sign-in page that names no job (Taleo's `flow.jsf`) never
    makes a job a duplicate of another.
  - anything else: flagged `unknown-page` with the URL.

  `classify_landing` takes only the job id, and `ready_to_submit`, `record_submission`
  and the account tools are refused until it has run. Following the button is capped:
  `record_step` counts each page on the way and `classify_landing` records the page it
  reads, and past 8 pages the job is flagged `step-cap` with the current URL; the
  runbook's own step cap then counts from the classified page. No open check is made for
  such a job: a request from the pipeline to a board could look like a bot, and the agent
  sees a closed posting on screen. Every board posting is classified: a runbook named
  after a board is never used for its pages.

**Browser rules.** The browser proxy (`AUTOPILOT_BROWSER_UPSTREAM`) enforces the board
rules on the agent's own Playwright calls (`src/boards/guard.ts`), judged on a snapshot
it takes just before each acting call: the page's URL, each element's own label and text,
and the dialog it sits in. It fails closed: on LinkedIn a selector, a ref the page does
not show or an element without a label is not clicked, and the agent's own description
can only get a call refused. In the Easy Apply modal only fields are typed into or
filled, and there is no double click, Enter or typed tab (each can press Submit).
LinkedIn is read only: no apply button is clicked except a link to the company's
website, nothing is typed, uploaded or filled, no connect, message, follow or profile
button is clicked, messaging, network and profile pages are not opened, no key but
scrolling and navigation keys is pressed, no script clicks or submits, and the apply flow
is not opened. The one exception (#71) is the job being applied to through Easy Apply,
while its landing is `linkedin-easy-apply`, and only on its own posting page: there the
Easy Apply button may be clicked (or its apply flow opened), elements inside the dialog
labelled "Apply to …" may be typed into, filled, selected and clicked, and only the job's
own staged files may be uploaded; the modal's Submit button only after `ready_to_submit`
cleared it. Other postings, the search box, messaging overlays and anything outside the
modal stay refused, and so does the job's own posting once it is no longer applied to. A
board stopped for the night is not opened or used again, and no board's login,
checkpoint or verification page is typed into.

### Pipelined run

Each job moves through its own states while the run is still discovering (issue #39),
so discovery, tailoring and applying overlap in one night:

- `start_discovery` reads the default sources in the background of the server process
  and returns at once; `get_discovery` shows its progress. Boards on different hosts are
  read at once through the same per-host limiter as before (no more requests per host),
  and each board is stored and scored as soon as its read finishes.
- **Running selection.** With `search.early_select_score`, a job scoring at
  least that is selected as soon as it is scored, never more than `batch_size` in all.
  `select_jobs` at the end gives the slots left to the best of the rest; jobs already
  selected count wherever they are now. Without the setting, selection is as before.
- **Drafting and applying during discovery.** The tailoring and applying tools (and
  `gate_jobs`, `stage_documents`) also work from phase `discovery` on, so jobs selected
  early are drafted (still bounded by the endpoint's parallelism limit) and released jobs applied
  to while discovery reads. The run's phase is the earliest stage still open; a stage's
  tools never work after its phase is completed. Applying stays one job at a time with
  the boards' caps and pacing. Before its phase, `next_job` and `next_application` answer
  `wait` with reason `upstream` while earlier stages may still hand them work, instead of
  ending the agent's loop; `wait` lets an agent wait without touching the browser.
- **Stop when the batch is full (#87).** With `early_select_score`, the read stops as
  soon as `batch_size` jobs are selected while sources are left (`get_discovery` state
  `batch-full`, `run_discovery` outcome `batch-full`): the unread sources carry over,
  read first, and the background read completes phases discovery and selection itself, so
  tailoring and applying never wait for a slow board. `get_board_searches` then returns
  `stop` and no searches, and `record_board_postings` is refused: the browser agent stops
  reading the boards.
- **Rounds (#87).** Once applying has drained the round (no job selected, drafting,
  drafted, released or applying), `start_round` puts the same run back into phase
  discovery with a fresh batch of `batch_size`; `start_discovery` reads every source again,
  the carried-over ones first. Jobs the run already has, whatever their state, are never
  selected again (in a later round a changed posting reopens only a job still discovered
  or filtered), so a round selects only new postings. Caps stay per night, and the run
  keeps one summary. `start_round` answers `started` false when the last round selected
  nothing, every job board is stopped or out of applications, or `max_rounds`
  (`pipeline.max_rounds`, default 4) is reached; `get_discovery` and the timings show each
  round's reads.
- **Cheaper board reading (#87).** `check_board_listings` takes the cards of a results
  page (id, title, company, location) and says which job pages to open: a posting known
  from an earlier page, round or night, and a title failing the title or exclusion
  filter, is not opened. It opens nothing and counts no view; pacing and the caps are
  unchanged.
- **Time budget.** A discovery read stops after `discovery_budget_minutes` (default 75);
  reads still running are dropped, and the sources not read carry over to the next run,
  read first. `run_discovery` keeps to the same budget and reports `unread`.
- **Stop and restart.** `stop_run` halts the background read. Jobs keep their states,
  and after `resume_run` (also after a restart) `start_discovery` reads only the sources
  the run has not read yet.
- `get_run_timings` reports wall-clock times per stage: when each phase began, each
  discovery read, the first and last job to enter each state, and when the `batch_size`-th
  job was drafted.

### Model controller and proxy

It works with any OpenAI-compatible endpoint and has no built-in one. Every setting is `AUTOPILOT_MODEL_*`;
the earlier `AUTOPILOT_LISA_*` names (all but the key) are still read when the new one is not set.

With `AUTOPILOT_MODEL_API` set (the endpoint's base URL, for example
`https://openrouter.ai/api/v1`; `otium init model` asks for it), the server runs a proxy on
`AUTOPILOT_MODEL_PROXY` (default `127.0.0.1:4100`). The agent harness uses the proxy as
its model provider, so every model call passes the controller, whatever the harness:

- The proxy adds `AUTOPILOT_MODEL_KEY` to each call, so the harness needs no model key.
- `start_run` and `resume_run` send a warm-up request, so the endpoint's cold start (137 s
  measured) does not fail the first job. Every call to the model endpoint is given up after 300 s.
- No answer, a timeout or a 502/503/504 marks the model endpoint **down**: `next_job` hands out no new
  job (`wait.reason` `model-down`), and the controller checks the model endpoint after 30 s, then twice
  as long each time, at most 10 minutes apart. A model call that finds the model endpoint down waits up
  to 240 s (inside the harness's own 300 s timeout) and is sent again once the model endpoint answers,
  else it gets 503 with `Retry-After`.
- An outage pauses the run, however long it lasts, and never stops it: the checks go on
  every 10 minutes at most, and the run goes on from where it was when the model endpoint answers. The
  Hermes profile retries a model call that finds the model endpoint down with growing waits
  (`agent.auto_recovery_cycles` 200: 15 s, 30 s, then 60 s apart, or the proxy's
  `Retry-After` up to 120 s), so an agent keeps waiting instead of ending its turn. Only
  the user ends the run.
- Parallelism starts at 8 for each run. A 429 or other 5xx halves it (once per 30 s
  burst), and so does a median latency over 30 s across the last calls (at least 5);
  each 5 healthy calls add one back, up to 8. `next_job` gives a new job only while
  fewer jobs are drafting than the limit (`wait.reason` `parallel-limit`); an agent
  always gets its own drafting job back.
- Model chains (#83): text calls go to the first model of `AUTOPILOT_MODEL_MODELS` (a
  comma list, required, no default) that the endpoint has, image calls to the first of
  `AUTOPILOT_MODEL_VISION_MODELS` (optional; without it a screenshot is dropped and the agent goes on).
  The single `AUTOPILOT_MODEL_MODEL` and `AUTOPILOT_MODEL_VISION_MODEL` name a one-model chain. The launcher passes the two lists. Whatever
  model the harness names, the proxy sends the call to its chain's working model: the
  vision chain when the name is in it, the text chain otherwise. When the model endpoint answers a model
  with 400 or 404 "Model not found", the call goes to the next model, and the run keeps
  that one; the warm-up at each run start tries the chain from the first model again. A
  5xx never moves along the chain (it is the busy or down policy above). When no text
  model exists, the model endpoint counts as down with the reason `no model in the chain exists on
  the model endpoint`, and the checks go on until one answers; when no vision model exists, an image
  call gets 400 `vision_model_unavailable` and the session goes on.
- A call with an image that the text model refuses (an error naming the image) is sent
  again to the vision chain.

`get_model_status` shows the state, proxy URL, limit, median latency, warm-up, outage and the
model chains (`models.text` and `models.vision`: chain, active model, models not found);
the run summary names the models in use.
Without `AUTOPILOT_MODEL_API` the controller is off and `next_job` is not paced.

### Over HTTP (the pipeline process)

With `AUTOPILOT_PIPELINE_LISTEN` (host:port) the server serves MCP over Streamable HTTP at
`http://host:port/mcp` instead of stdio (#52). Every request must carry
`Authorization: Bearer $AUTOPILOT_PIPELINE_TOKEN`, compared in constant time; anything
else gets 401 before it reaches a tool, and the server refuses to start without a token of
at least 32 characters. Each MCP session gets its own server over the shared state
database, model controller and browser proxy, as each stdio subprocess did.
`test/pipeline-http.test.ts` drives it through `PipelineHarness` with
`{ transport: "http" }`.
