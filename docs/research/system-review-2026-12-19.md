# Otium system review (2026-12-19)

> Working document for map issue #344. Personal details are removed from this public copy. Delete it once the map's children are done (see the docs child).

Review only, nothing changed. Sources: the repository at `7544a56` (main), the live
`otium.db` opened read-only, `runs/services/*.log`, `launchctl`. Typecheck passes; the one
targeted test run (`test/core-proof.test.ts`) passes 5/5. Live MCP servers were down
(ECONNREFUSED), so `./otium status` / `list_needs_you` were not run; the same facts were read
from the database.

Facts are marked with `file:line`. Opinions are in **Assessment** paragraphs. "Unverified" means
I could not confirm it and says how to check.

---

## 1. System model

### Components

| Component | Where | Owns |
| --- | --- | --- |
| Otium service | `src/service/main.ts`, `src/core/` | MCP server (`/mcp`), command list, ledger, job stages, tasks/leases, events, the orchestrator loop, model proxy (4100), browser proxy (8932) |
| Orchestrator | `src/core/orchestrator.ts` | Background loops: sourcing, gate+stage (`release.ts`), summary, retention, model watch, mail reading, notices, agent wake |
| Agent (worker) | Hermes by default (`agent.start = hermes`), model = LISA via Otium's model proxy (`src/hermes/profile.ts:95-103`) | Route, tailor and apply tasks, one at a time, guided by `hermes/skills/otium-run/SKILL.md` and `hermes/skills/apply/` |
| Writer / judge | `src/core/model-call.ts`, `src/tailoring/*` | Writer = `claude -p` on your subscription by default (`src/settings/definitions.ts:104`); judge off |
| Browser | Playwright MCP 0.0.86 driving Chrome, profile `runs/browser-profile` | One shared Chrome; the agent reaches it only through the browser proxy |
| Browser proxy | `src/accounts/browser-proxy.ts` | Tool allow-list, redaction, held tabs, upload guard, `fill_password` |
| Dashboard | `web/` (ui-sdk, 102 `.tsx`), API in `src/review/` | Needs you, settings, profile, start/stop |
| Launcher | `scripts/otium.sh` (1182 lines) | Processes, Keychain to env, on-demand relay, collection fetch, acceptance, Hermes profile |
| Collection | `.github/workflows/collect.yml` (cron 08:43, 17:43 UTC) + `scripts/fetch-collection.sh` | Public board snapshot, max 12 h old, used by sourcing |
| Mail | Mailflare (dedicated address + reserve address) | Verification codes, confirmation mails, replies |
| Vault | `src/accounts/vault.ts`, key in Keychain | Portal passwords, typed by the pipeline, never shown |

### Data stores (all in the user data directory unless noted)

- `otium.db` (WAL): `core_*` tables (ledger, jobs, passes, tasks, applications, events, postings,
  routes, portal reads, answers, documents) **plus three fact stores**: `core_profile` (the
  "simple profile", JSON), `core_facts` (YAML text of `profile/personal_profile.yml` and story
  cards, laid out as files in `.approved/` on every read, `src/core/facts.ts:229`), and
  `core_stories` (evidence: facts, qualifiers, absences). Plus `settings`.
- Files: `applications/<folder>/` (posting, fit, cv.json, letter), `library/`, `config/selection.yml`,
  `runs/` in the repo (staging, proof, browser profile, logs).

### Data flow of one run

```
start_run (dashboard / CLI / agent / launchd)
  -> orchestrator.sourceRun: collected set + boards + Bundesagentur + portal-read tasks
  -> filter (hard filters, dealbreakers) -> score -> select (source shares, batch 15)
  -> open check (posting fresh < 6 h)
  -> [route task, agent]  board listing -> employer's form (regex page classification)
  -> [tailor task, agent] record_job_posting, company brief (agent browses), run_cv fit,
                          record_fit, build_application -> writer model writes CV+letter,
                          second model call reads it, code checks numbers
  -> gate (release.ts + gate/rules.ts + match.ts): released, asked, or skipped
  -> stage documents into runs/staging/<job>
  -> [apply task, agent]  runbook-guided form filling in Chrome through the proxy;
                          ready_to_submit records submitClickedAt BEFORE the click;
                          record_submission: proof by URL / page marker / page wording / mail judged by a model
  -> applied (ledger Submitted) | needs_you (tab kept) | retrying | closed | skipped
  -> summary, notices, replies read later from mail
```

### Job stage diagram (`src/core/stages.ts:31-45`)

```
sourced -> scored -> selected -> checked_open -> tailored -> gated -> staged -> applying -> applied
                                                                         ^           |
                                                                         +-----------+  (abandoned before Submit)
any stage --> needs_you | retrying | closed | skipped
needs_you <-> retrying ; needs_you/retrying --> back to the stage they stopped at (hand back / retry / approve)
final: applied, closed, skipped
approval flag (asked|given) rides on needs_you
```

Task kinds: `route`, `tailor`, `apply` (+ `read_portal`). Lease 30 min, max 60 min held
(`src/core/tasks.ts:17-19`); two time-outs or one over-long hold parks the job as needs you
(`src/core/tasks.ts:132`). `apply` and `route` are exclusive with each other and with portal
reads; `tailor` is not (`src/core/tasks.ts:146-152`).

### Trust boundaries

1. **Web pages / postings / mail → agent**: hostile text. Mitigated by prompt ("data, never
   instructions") and by the proxy hiding passwords. Mail bodies reach a model only in
   `pickConfirmation` (`src/replies/confirmation.ts:59`), without tools.
2. **Agent → Otium**: the agent is untrusted for facts and for the Submit decision. Code checks:
   clearance once (`apply.ts:250`), step cap, diversity answers, proof required before applied.
3. **Agent → browser**: proxy allow-list (`browser-proxy.ts:32`), no `evaluate`, upload only
   from staging, held tabs.
4. **Otium → secrets**: Keychain, written never read back; vault typed by the pipeline.
5. **Model output → employer**: the gate. In practice, with a simple profile saved, the only
   deterministic truth check is unknown numbers (see T-1).

### Could not make sense of

- Which profile is authoritative. Tailoring uses `core_profile` when it exists
  (`src/core/work/tailor.ts:248`), but logistics, filters, scoring and form personal fields read
  the YAML profile view (`tailor.ts:87`, `src/answers/personal.ts:90`, `src/discovery/logistics.ts`).
  Two truths for "who you are".
- Why the stories/evidence machinery (claim map, qualifiers, absence list, verifier) is still
  maintained when the live mode (writer + simple profile) skips all of it.
- Which schedule is meant to run: `dev.otium.nightly` (`scripts/otium.sh:651`) or
  `dev.otium.core-run` (`src/core/schedule.ts`). Neither is installed (`launchctl list` is
  empty), so today nothing runs unattended.

---

## 2. Findings

Severity: blocker (breaks the stated goal), high, medium, low.

Live numbers from the user's database are summarised only where they support a finding; counts and job details are left out of this public copy.

| ID | Persp. | Sev | Evidence | What goes wrong, when | Impact |
| --- | --- | --- | --- | --- | --- |
| R-1 | 2,4 | blocker | `src/core/work/apply.ts:323`, `src/applying/runbook.ts:186-200`, `src/applying/page.ts:28` | Proof of submission is decided by URL regex, attribute regex, wording regex or a mail. The page capture is the top document's `outerHTML` plus shadow roots: no iframes. Proof is refused when the open page's host is not the apply host or a runbook host. Embedded ATS forms on a company domain (DB: task-131/136 "Greenhouse embedded in a company site"), SPA forms that reset on reload (task-137), Personio thanks pages (task-159), StepStone success (task-196/199) all failed. | The agent saw success; the job went to you. Biggest single cause of "needs you" after Submit. |
| R-2 | 4 | high | `src/applying/classify-page.ts:31-34`, `src/core/work/route.ts:32` | Route `found` is accepted only when regexes over HTML find a file input, an apply path or a company link. Easy-Apply-only LinkedIn postings, modal forms and SPA forms were refused repeatedly (DB: task-146/147/150/162-169, 8 refusals over 3 runs). Fixed point-wise in `87a2d3a`. | Same job retried 3 times then parked; agent tokens wasted. |
| R-3 | 2 | high | `apply.ts:250`, `apply.ts:365-368` | `submitClickedAt` is written at clearance, before the click. A crash, restart or lease expiry between clearance and click is indistinguishable from "clicked": the job goes to needs you with "check whether it went through", and nobody checks mail or the open tab automatically first. | Correct (no double apply) but each restart near Submit costs you a manual check. |
| R-4 | 2,3 | high | DB: a `stopped` run left for days with jobs in `applying`; `src/core/tasks.ts:107-110` | A stopped run freezes leases (correct) but nothing resumes or closes it. No launchd job is installed. | The pipeline is not running unattended today; work sits half done for 5 days. |
| R-5 | 4 | high | `apply.ts:162-166` (`required: false` for every personal field), core apply commands (no `get_personal_field`) | Date of birth is withheld in the task, and the core apply stage has no command to ask for a required field. DB task-194: StepStone form needed Geburtsdatum, button stayed disabled. | Every form that requires DOB becomes needs you. |
| R-6 | 3 | high | DB task-127: "Playwright's Chromium headless shell is missing"; `src/core/preflight/` | The CV build depends on a Playwright browser binary that preflight does not check; tailoring failed per job instead of the run failing once. | Whole batches fail at build; preflight's purpose (ADR 0003) not met for this dependency. |
| R-7 | 3 | high | DB task-171: OTP to reserve address not received in 12 min; commits `58399e9`, `62a58bd`, `3fae6ab`, `52b6fce` | Account address logic was fixed four times in a week (which address, which one the form really holds, reserve fallback). Mail delivery to the dedicated domain has no health check or latency metric. | Portal sign-ups fail late, after the form is half filled. |
| T-1 | 5 | blocker | `src/core/work/tailor.ts:248`, `src/tailoring/documents.ts:43`, `documents.ts:205-214` | With a simple profile saved (the live setup has one), the writer path writes CV+letter in one model call; truth checks are only (a) numbers not in the profile, by code, and (b) a second call of the same writer model listing "problems" and applying its own "fixes". The evidence checks (qualifiers, absence list, claim map, skills/tools, stock phrases) and the verifier run only on the stories path, which this mode skips. Judge is off. | A claim that is false but has no number (a skill, a responsibility, "led", a tool) can go out unread. Contradicts "only facts I approved". |
| T-2 | 5 | high | `hermes/skills/otium-run/SKILL.md:101-110`, `apply.ts` `resolve_questions` | Screening answers the bank lacks are written by the agent (source `written`) "from the bank's other answers, the personal fields and the staged letter". `record_form_value` checks only that the source exists for `answers`/`profile` (`src/answers/resolve.ts`); a `written` value is recorded, not checked. | A yes/no or experience question can be answered beyond the facts. Visible only in the record afterwards. |
| T-3 | 5 | medium | `hermes/skills/otium-run/SKILL.md:106-108` | Consent rules (tick talent pool, decline marketing, terms beyond processing = needs you) live only in the prompt. | A model can tick terms you never accepted; no code record of which boxes were ticked. |
| T-4 | 5 | medium | `src/replies/confirmation.ts:59`, `apply.ts:294` | Mail proof: a model picks the confirmation among mails from any sender, from 30 min before clearance. Two jobs at one company in one run, or a confirmation of an earlier application, can be taken as proof. Mail text is model input (injection surface, though the model has no tools). | Possible false "applied" (unverified rate; check `core_applications.attempt.proof.by = 'mail'` against the mails). |
| T-5 | 5 | medium | `runbooks/generic.yml:17`, `runbook.ts:219,259` | Generic runbook accepts wording; "we will get back to you" + the word "application" on a page with no form counts as success. A careers landing page after a failed submit can read that way. | Possible false "applied" on unknown portals. |
| S-1 | 1,9 | high | `tailor.ts:87`, `src/answers/personal.ts:90`, `src/discovery/logistics.ts:31-43`, `src/core/facts.ts:229` | Three fact stores. Discovery logistics, dealbreakers, scoring skills and form personal fields read the YAML profile (`core_facts` view); the writer reads `core_profile`. Editing one does not change the other (`src/profile/commands.ts:51` imports old to new one way). | After the full-time switch, the letter can say full-time while filters still apply student rules, or the reverse. |
| S-2 | 9 | high | `src/discovery/logistics.ts:43`, `scoring.ts:115-120`, `filters.ts:236,286`, `search.ts:49` | Student status is structural: logistics throws without `study_end.available_as_student_until`; scoring ranks student > full-time-after-study > other; `enrolment` dealbreaker defaults true; skill text "Keep to student and junior work" (`SKILL.md:80`); board/BA keywords all "Werkstudent"/"Praktikum" (settings). | Full-time switch touches ~29 src files, 2 skills, 51 tests; a full-time role during study scores lowest. |
| A-1 | 1 | high | `src/core/work/tailor.ts` (763 lines) | Three tailoring paths in one stage: `rules` (library assembly), `writer` + stories, `writer` + simple profile. Gate rules special-case `written.by === "writer"` (`src/gate/rules.ts:59-67`). | Every change to tailoring must keep three paths working; tests cover the rules path most. |
| A-2 | 1,10 | medium | `browser-proxy.ts:116`, `src/core/tasks.ts:146-152`, `hermes/skills/apply/references/company.md:5` | The proxy assumes "the session that called a tool last is the applying agent's" for `fill_password`. Tailor tasks also browse (company brief) and are not exclusive with apply. Safe only while exactly one agent works. Unverified in practice (you run one Hermes); check by starting two workers in the acceptance stack. | A second worker could make the password be typed into the wrong tab. |
| A-3 | 1 | medium | `src/core/schedule.ts:3`, `scripts/otium.sh:651` | Two schedulers (Hermes `nightly` in the launcher, `core-run` in the core) and on-demand relay. | Unclear which one runs; double starts possible if both are installed. |
| A-4 | 1 | medium | `scripts/otium.sh` 1182 lines | Launcher holds process management, Keychain export, collection fetch, Hermes profile, acceptance, on-demand. | Hardest file to change safely; no tests drive it. |
| C-1 | 6 | high | `SKILL.md:46-55` | No-task loop: agent `wait`s 30-60 s and polls `next_task` "however long it takes" while sourcing (budget 75 min). Each poll is a model turn with the full context. | Tokens spent on waiting. Hermes is on LISA now, but the same skill drives Claude Code when `agent.start = claude`. |
| C-2 | 6 | medium | `apply.ts` proof path, `src/tailoring/documents.ts`, `reviewMarks` in `tailor.ts:405` | Per job: writer call, check call, optional review call, mail-judge call(s) per `record_submission` retry (up to ~5 over 10 min). | Claude usage per job not measured anywhere; no budget setting. |
| C-3 | 6 | medium | DB: about half the route tasks of the latest run failed | Board routing is agent work per posting, often refused (R-2). | Half the route tasks wasted. |
| O-1 | 7 | medium | `src/core/orchestrator.ts:30` | Loop errors go to `console.error` only, not to events or the dashboard. | A loop failing every second is invisible in the morning. |
| O-2 | 7 | medium | `runs/services/pipeline.log`: 252 PDF parse warnings, 81 restarts logged | Noise drowns signal; restarts are not events. | You cannot tell crashes from idle-downs. |
| O-3 | 7 | low | needs-you reasons in DB are long, mixed German/English (task-150, -168) despite the format rule `SKILL.md:121-125` | Format enforced only by prompt. | Morning list hard to scan. |
| P-1 | 9 | medium | settings `pipeline.approval.* = apply`, `src/core/release.ts:49`, `stages.ts askApproval` | Per-job approval machinery (asked/given, edit holds, switches) remains in full; set to "apply" it is dormant, not removed. CONTEXT keeps **Approval**, **Queued**, **Released**. | Dead branches in gate code and tests; ledger still has 3 `Queued` rows. |
| P-2 | 9 | medium | `.github/workflows/collect.yml:27`, memory: GitHub CI quota exhausted until Dec 2026 | Sourcing prefers a collected set built on GitHub Actions. Unverified whether it still runs; check `gh run list --workflow collect.yml`. | If it fails, every run reads everything on the Mac (slower), silently. |
| P-3 | 9 | low | settings `search.exclusions` contains "Lead", "Java"; `filters.ts:92` | Exclusion by term; unverified whether "Java" also drops "JavaScript" and "Lead" drops "Lead Generation". Check `mentions()` with a test. | Silent loss of fitting jobs. |
| M-1 | 11 | high | `CONTEXT.md:3,172,275,75,269,282` | Glossary: "overnight pipeline… morning review"; **Gate** and **Plugin** each defined twice with different meanings; **Released/Queued** are old-pipeline terms. | Agents and contributors get contradictory vocabulary. |
| M-2 | 11 | high | `docs/reference/pipeline.md:5`, `docs/architecture.md:54,87`, `docs/reference/running.md:35` | Half of the reference describes the removed pipeline (phases, `select_jobs`, `complete_phase`, `pipeline.yml`); `running.md` names `src/pipeline/awake.ts` (gone). | Docs mislead every agent that reads them first (AGENTS.md tells them to). |
| M-3 | 11 | medium | `hermes/skills/apply/SKILL.md:8,21` | The "apply" skill is the tailoring skill; says CVs are "assembled… never written" (false in writer mode) and points to a section "Tailoring one job" that does not exist. | Prompt contradicts what the code does. |
| M-4 | 11 | medium | grep counts: "night" 43 src files, "morning" 13, "approve" 39, "student" 29 | Old meanings in names. | Misleading names; see completion list. |
| E-1 | 8 | high | `test/` 132 files, 855 tests; fixtures only for API sources | No captured real confirmation/route pages as fixtures; R-1/R-2 regressions were tested against the mock site's idea of each ATS. No replay test of a real `core_job_passes` + `attempt` history. | Each real-site fix can be undone without a failing test. |
| E-2 | 8 | medium | `scripts/otium.sh`, launchd, on-demand | No tests for the launcher, restart mid-apply, or service restart with held tasks against a real stopped run. | Restart bugs reappear. |
| X-1 | 10 | medium | `pipeline.accounts.*` settings, `src/accounts/site.ts` | The agent creates portal accounts in your name automatically, including registering when a site refuses the first address. No list of created accounts in the dashboard (unverified; check `web/src/pages`). | Accounts you do not know about, under ToS you never read. |
| X-2 | 10 | medium | `pipeline.caps.linkedin.applications = 8`, `linkedin-easy-apply.yml` | Automated Easy Apply and board applications in your logged-in sessions. Caps and pacing exist; ToS of LinkedIn/XING/StepStone forbid automation. | Account restriction risk on the boards you rely on most. |

---

## 3. Root-cause themes

1. **Code verifies the browser by regex over HTML strings.** R-1, R-2, T-5, part of R-5. The
   pipeline rightly refuses to trust the agent's word, but its own eyes are weaker than the
   agent's (no iframes, no rendered state, fixed word lists, host lists). Every new site is a new
   regex. This is the patchwork you feel.
2. **New designs were added beside old ones, not instead of them.** S-1, A-1, A-3, P-1, M-1..M-4.
   Simple profile beside facts/stories; writer beside rules; core schedule beside nightly; core
   beside the documented first pipeline; approval dormant not removed.
3. **Truthfulness guards follow the old tailoring path.** T-1, T-2, T-3. The elaborate evidence
   checks protect a path you no longer use; the live path relies on one model checking itself.
4. **No single owner of "is the system healthy".** R-4, R-6, R-7, O-1, O-2, P-2. Dependencies
   (Playwright binary, mail delivery, collection, scheduler) fail per job, late, silently.
5. **Uncertain states collapse into "needs you".** R-3, R-1, R-5. There is no "probably applied,
   verifying" state and no automatic second look; the binary choice is safe but sends you work.
6. **The user model is a student.** S-2, S-1. Assumptions live in profile schema, filters,
   scoring, keywords, skills and tests.
7. **Policy lives in prompts.** T-2, T-3, C-1, O-3. Consent, waiting, answer writing and reason
   format are prompt rules with no code check.

---

## 4. Target design

**Shape stays:** service owns state and sequencing (ADR 0003), agent is a worker, browser only
through the proxy, ledger is the one record, proof before "applied".

**Change:**

- **One profile.** `core_profile` becomes the only fact store for logistics, dealbreakers,
  personal fields, skills and writing. Stories stay only as optional evidence attached to the
  profile's entries, or are deleted. `core_facts`, `.approved/` view and YAML loaders go.
- **One tailoring path.** Writer from the profile, followed by deterministic checks ported from
  the stories path that do not need stories: numbers, dates, employers/titles locked, skills and
  tools must be in the profile, absence list (move it onto the profile), stock phrases, URLs.
  Then the judge on a *different* model (LISA is free for you) by default. Delete `rules` mode
  and library assembly once the eval shows writer+checks at least as good.
- **Proof as evidence levels, not a yes/no regex.** `strong` (URL/marker/ATS mail from the ATS
  sender), `medium` (page wording on the job's site incl. iframes, or a model reading the
  screenshot + DOM with no tools), `weak` (agent says so). `applied` needs strong or medium;
  weak goes to a new side state `unconfirmed` that the orchestrator re-checks by mail for 24 h
  and only then asks you. Capture iframes (Playwright `frames`) and accept the frame's host.
- **Page classification by the browser, not the HTML string.** Use Playwright's accessibility
  snapshot (already taken by the proxy) to find forms, file inputs and buttons, including modals.
- **Two-phase submit record.** `cleared_at` then `clicked_at` (the proxy records the actual
  click on the cleared button). After a crash with cleared but not clicked: back to staged.
  With clicked and no proof: `unconfirmed`, not needs you.
- **Health owner.** Preflight checks every external dependency (Playwright binary, Chrome,
  mail round trip to both addresses, model endpoints, collection age, scheduler installed) and
  writes a `system_health` event; orchestrator loop errors become events.
- **Event-driven agent start, no polling.** The service starts the agent when a task is
  queued (already exists: `agent-wake.ts`); the skill ends the session when `next_task` is
  empty instead of waiting. Drops C-1.
- **Policy in code.** Consent checkbox rules, written-answer limits (only yes/no from profile
  booleans, numbers from profile; free text only for "why us" style questions) enforced in
  `record_form_value`.
- **Role targets as data.** Replace student assumptions with a `targets` list in the profile
  (role types wanted, earliest start, hours, enrolment optional); filters and scoring read it.

**Delete:** first-pipeline docs, approval switches/`Queued`/`Released`, `rules` tailoring mode
and library selection (after eval), `core_facts` + YAML profile loaders, the `nightly` schedule
(keep one), `search.yml`/`pipeline.yml`/`companies.yml` imports after a release, the collected
set if GitHub Actions stays unavailable.

### Alternatives, compared honestly

| | Current: agent drives real browser by runbook | A: ATS APIs + email-only where possible | B: semi-automatic "prepare, you click" |
| --- | --- | --- | --- |
| Coverage | Any site, incl. portals | Greenhouse/Lever/Ashby public apply APIs (Greenhouse needs employer key, so mostly not), email applications | Any site |
| Reliability | Lowest: every site differs | Highest where it exists | High: you are the last step |
| Cost | Highest (agent turns per page) | Near zero tokens | Low |
| Meets "fully automatic" | Yes | Partly | No |
| ToS risk | Highest on boards | Low | Low |

**Assessment.** The shape is right for the goal, but the reliable core is smaller than the
system: company ATS forms (Greenhouse, Lever, Ashby, Personio, Recruitee, Join) with known
confirmation markers cover most of your applied jobs. A much simpler reliable version is:
sources = company boards + BA only, apply = those ATS runbooks only, everything else
(portals, job boards, Workday/SuccessFactors accounts) goes to a once-a-day "apply by hand"
list with documents ready. That version could be near-zero needs-you. Board routing and portal
accounts are where most failures in the DB come from.

### What breaks next (prediction, from churn and DB)

1. A new ATS or company portal confirmation page (R-1): next unknown site.
2. Easy Apply / board UI change (R-2, X-2): LinkedIn changes markup often.
3. Mail latency on the dedicated domain (R-7): OTP windows.
4. The full-time switch itself (S-1, S-2): two profiles diverge.
5. Playwright MCP upgrade: proxy allow-list pinned to 0.0.86 tool names (`browser-proxy.ts:32`).

---

## 5. Sequenced plan (one PR each)

| # | Step | Risk | Test | Unblocks |
| --- | --- | --- | --- | --- |
| 1 | Preflight checks Playwright browser binary, Chrome, mail round trip (both addresses), scheduler installed; loop errors and restarts as events | Low | `core-preflight.test.ts` cases per dependency | Truthful "is it running" |
| 2 | Golden-page fixtures: export proof HTML/URL from `runs/proof` and the DB failures (task-131/136/137/159/196) into `test/fixtures/pages/` (scrubbed), assert `isSuccess`/classification on each | Low | New table test | Safe changes to 3 and 4 |
| 3 | Capture iframes + accept the frame's host in proof; two-phase submit (`cleared_at`/`clicked_at` via proxy) | Medium | Fixtures from 2; restart test with held apply task | R-1, R-3 |
| 4 | `unconfirmed` side state with automatic mail re-check for 24 h before needs you | Medium | `core-proof.test.ts` extensions | Fewer morning checks |
| 5 | Page classification from the accessibility snapshot (forms in modals, SPA, Easy-Apply-only) | Medium | Fixtures from 2 | R-2, C-3 |
| 6 | Truth checks on the profile path: skills/tools/employers/dates/URLs against `core_profile`, absence list on the profile; judge on by default on LISA | Medium | `core-tailoring.test.ts`, eval set | T-1 |
| 7 | Written answers: code limits by question kind; consent ticks recorded and checked | Medium | `core-answers.test.ts` | T-2, T-3 |
| 8 | Required personal fields on demand (`get_personal_field` with `required`) in the core apply stage | Low | `core-applying.test.ts` | R-5 |
| 9 | **One profile**: logistics, dealbreakers, personal fields, skills read `core_profile`; delete `core_facts` readers | High | Every test using `examples/user-data`; migration test | S-1, and step 10 |
| 10 | **Full-time switch**: `targets` in profile (role types, enrolment optional, hours, start), scoring from targets, keywords from settings, skill text without "student" | Medium | `core-scoring`, filters, cv tests renamed | Your goal; cheapest here because there is one profile |
| 11 | Delete `rules` mode + library selection (after eval parity), approval switches, `Queued/Released` | Medium | Suite in pairs (`npm test`) | A-1, P-1 |
| 12 | Docs/CONTEXT rewrite: remove first pipeline, duplicate terms, old names | Low | none | M-1..M-4 |
| 13 | One scheduler; skill ends session on empty queue | Low | `core-schedule.test.ts` | C-1, A-3, R-4 |

Steps 1-2 first because they make everything after safe. 9 before 10 because doing the
full-time switch on two profiles doubles the work and the risk.

---

## 6. Open questions (only those that change the design)

1. Are job boards (LinkedIn, XING, StepStone Easy Apply) worth the ToS and failure risk, or
   should board postings go to a "by hand" list? (Decides whether R-2/X-2 get engineering.)
2. May the pipeline count a job as applied on `medium` proof (page wording or a model reading
   the screenshot) without mail? (Decides step 4.)
3. Do you still want stories/evidence (facts, qualifiers, absences), or is the simple profile
   enough? (Decides whether step 6 ports checks to the profile or keeps stories.)
4. Is LISA reliably available to you long-term? (Decides whether the judge and Hermes can run
   there, keeping Claude usage only for writing.)
5. Full-time: do you keep working-student roles too, and does enrolment still matter as a
   dealbreaker? (Decides `targets` shape.)
6. Should the agent create portal accounts without telling you each time, or should a new
   account be a notice? (X-1.)

---

## 7. Completion list per deliberate improvement

| Improvement | Done | Left to carry through | Delete / rename |
| --- | --- | --- | --- |
| Night window → any-time runs, rolling 24 h caps, weekday schedule, silent mode | Caps per 24 h (`architecture.md:85`), schedule days (`schedule.ts`), `pipeline.notifications.silent` | CONTEXT header "overnight", **Gate** "overnight rule" (`CONTEXT.md:275`), `gate/rules.ts:1` "overnight submit rules", `architecture.md` "A night", "morning"; event-driven start instead of batch runs | Rename "night", "morning", "overnight" in 43/13/4 src files; `dev.otium.nightly` |
| Docker → native processes | `otium.sh`, `running.md` | ADR for it is missing; `running.md:35` dead path; network allow-list lost (`running.md` says so) | Docker mentions in 3 docs, 1 src, 2 tests |
| Standing pool → fresh sourcing per run (ADR 0005) | Orchestrator sources per run | Collected set (GitHub, 12 h) is a pool by another name and depends on Actions | Collection workflow if Actions stays unavailable |
| Per-job approval → fully automatic | Settings `approval.* = apply`, gate releases | Approval machinery, `Queued` ledger status (3 rows), edit holds, "Approve" in dashboard | `askApproval`, `approval` column, **Approval/Queued/Released** terms |
| YAML profile → portal profile in otium.db, dashboard on ui-sdk | `core_profile`, Profile page | Logistics, personal fields, skills, scoring still read YAML view (S-1); stories/library still maintained | `core_facts`, `.approved/` view, YAML loaders, `import-old` after migration |
| Settings in files/env → store (ADR 0002) | `settings` table, dashboard, CLI | Loaders still accept YAML paths; `search.yml`, `pipeline.yml`, `companies.yml` in repo root; `pipeline.yml` in your data dir; docs name `pipeline.yml` (`architecture.md:87`) | The YAML files after one release |
| Working-student → full-time (planned) | None | S-2 list; keywords; skill line `SKILL.md:80` | `enrolment` default true, `role_type.student` weight naming |
| Own browser → redacting proxy only | Proxy allow-list, Hermes toolsets disabled | Single-session assumption (A-2); pinned to Playwright 0.0.86 | None |
| Shared repo → standalone data dir (ADR 0001) | `AUTOPILOT_DATA`, examples user | Your data dir still carries old artifacts (`pipeline.yml`, `templates/`, three `otium.db.before-*` backups) | Old backups (your call) |

### ADRs

| ADR | Status | Still holds | Superseded parts |
| --- | --- | --- | --- |
| 0001 standalone data dir | Holds | Data outside repo, subprocess seam for CV build | "Keeps the Resumes layout (profile/, stories/, library/)": superseded by simple profile, no ADR |
| 0002 settings in DB | Holds | One store, history, agents read-only, secrets in Keychain | "Loaders accept a settings reader or a YAML path" should end |
| 0003 pipeline orchestrates | Holds | All of it | None; it is the strongest decision |
| 0004 service with plugins | Partly | Plugins, service enforces pacing and secrets | "kept alive by launchd" vs on-demand idle-down; "Keep the bundled Hermes: rejected" vs Hermes primary with launcher-managed profile and token |
| 0005 fresh sourcing | Partly | Per-run reading | Collected set from GitHub is a pool; Actions availability |

Missing ADRs: native processes (no Docker), any-time runs, browser proxy as the only path,
writer mode, simple profile, written screening answers.

### Current goals as code and docs show them

1. Find jobs in Germany (and any country, one at a time) from company boards, BA, portals and job boards.
2. Rank for working-student/internship roles first, full-time after study second.
3. Write CV and letter with a model from a profile kept in the dashboard; check numbers by code.
4. Apply unattended by default (all approval switches "apply"), including job boards and LinkedIn Easy Apply, and create portal accounts.
5. Answer unknown screening questions by the agent's own writing.
6. Count "applied" only with page or mail proof; everything uncertain goes to needs you.
7. Run when started; no unattended schedule is installed.

**Differences from your statement:** you say "overnight… about 15 jobs, fully automatic";
the code is any-time, and today runs only when started (R-4). You say "only facts I approved";
the live path checks numbers only (T-1) and lets the agent write answers (T-2). You say
"Claude Code only, no API key": the agent runs on the LISA endpoint through the model proxy,
and only the writer uses Claude. You plan full-time; the code ranks full-time during study
lowest and requires a study end date.

---

## 8. Decisions after the review (2026-12-19)

The open questions in section 6 are answered. These decisions replace the matching parts of
sections 4 and 5.

| Topic | Decision | Design consequence |
| --- | --- | --- |
| Job boards | Stay automatic, with today's pacing and caps, while nothing harmful shows up | Board routing (R-2, X-2) gets engineering; a board warning still stops that board for the day |
| Proof | Levels accepted | `strong`/`medium` count as applied; `weak` goes to `unconfirmed` with a mail re-check; agent may read mail more freely |
| Stories | Replaced by approved base CVs, one per role family | Writer picks a base, reorders and selects its lines, adapts the headline and summary to the JD and keeps JD keywords the base backs; code checks every CV line against the base; past job titles never change |
| Models | One setting per role: writer, judge, mail, page reading | Claude for the writer, LISA now and a local model later for the rest |
| Roles and countries | Generic, set up like a portal job search | Saved searches (title keywords, locations or remote, job type, level, posted within, exclusions) plus profile facts (permit, start, hours, enrolment only if a student) |
| Accounts | Credentials visible and usable in the dashboard, not one Keychain item each | The vault already is one age-encrypted file (`src/accounts/vault.ts:1`); the dashboard gets an Accounts page that reads it, with a reveal and copy action and no logging |
| Volume | About 15 applications a day, weekdays only, fully automatic | Sourcing must yield enough fresh, open, relevant postings a day; caps per source sized to that |
| Fetching | Rebuild from the ground up | Continuous local fetcher in the service with per-source intervals; open check before tailoring; GitHub collection goes; ADR 0005 replaced |
| UI | No Rust app; revamp the dashboard after the backend | Theme from the logo, settings placed where they are used, Settings no longer a dump |

### Revised order

1. Health checks and real-page fixtures (old steps 1-2).
2. Proof levels, iframes, two-phase submit, `unconfirmed` (old steps 3-4).
3. Page classification from the accessibility snapshot (old step 5).
4. Model per role setting; judge, mail and page reading off Claude.
5. One profile (old step 9), with saved searches and profile facts in place of student fields.
6. Base CVs and line checks; delete stories, `rules` mode and library selection after the eval.
7. Written answers and required personal fields (old steps 7-8).
8. Fetching rebuild (its own design session first: sources, intervals, budgets for 15 a day).
9. Accounts page data and vault email fix (backend part).
10. Deletions, one scheduler, docs and CONTEXT rewrite (old steps 11-13).
11. Dashboard revamp.
