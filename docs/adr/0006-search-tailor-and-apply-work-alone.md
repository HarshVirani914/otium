# Search, Tailor and Apply each work alone; Autopilot connects them

Finding jobs existed only as the first step of a run: postings were stored per run, every one was scored for applying, and a user who only wanted to look for jobs still needed an agent, a model and an approved base CV. Runs also read their sources from scratch (ADR 0005), which took up to 3 h 40 min for one batch of 15, and part of the reading depended on a GitHub Actions quota.

We decided that Otium is one app with three modules, each useful with the other two switched off, and a fourth part that connects them:

| Module | Takes | Gives | Needs, when used alone |
| --- | --- | --- | --- |
| **Search** | the saved searches | the job list: every job found, once, with its details and its links | nothing but a saved search; a portal also needs the user's login |
| **Tailor** | a posting, from the job list or pasted | a CV and a cover letter | the profile, an approved base CV, a writer model |
| **Apply** | an application address and documents, from Tailor or the user's own | an application with its proof | the profile, the answers, an agent, the browser |
| **Autopilot** | the job list | jobs taken through tailoring and applying by themselves | all three |

- A module never imports another one. They pass each other plain records (a job, a posting, a set of documents, a result), and only Autopilot knows all three. A test holds this line.
- What several modules use is shared ground below them: profile, documents, answers, ledger, events, settings, model roles, and the pacing that counts a portal's caps for Search and Apply together.
- Each module checks only its own needs, says what it lacks, and can be switched off. A missing model stops Tailor, not Search.

## The job list replaces reading everything in every run

- Search reads in the background while Otium runs: the Bundesagentur every 2 hours, company boards daily, portals twice a day within their caps. After sleep or a restart it reads what is due. The user can ask for a read at any time.
- The saved searches are the only definition of what to look for, for every source. Each has a few **queries** sent to the sources, besides the filters applied to what comes back.
- A job found in several places is one job with several links. It leaves the list when a complete read of its board no longer has it, when it is seen closed, or 15 days after it was last seen.
- ADR 0005 rejected a standing pool because it hands out postings removed since they were read. The answer to that stays: a job is checked open right before tailoring and again on the application page.
- The company list grows from employers whose jobs fit a saved search. The large seed lists are not read as a whole: in a sample of 120 boards 42 did not load and 2 had a fitting job.
- The GitHub collection is removed. Nothing is fetched while the Mac is off.

## Applying as jobs appear

- Each saved search is **show only** or **show and apply**. Only Autopilot scores a job, and only for searches that apply; a show-only search never causes a model call or a score.
- Autopilot has one switch, off until the user turns it on. While it is on and Otium runs, it takes the best new jobs as they appear, up to the daily number (15), shared between the searches; a share left unused goes to the others.
- There is no batch and no approval per application. ADR 0003 stands: the pipeline orders the work and each job moves through its own stages. Only the run around them goes.
- The company's own application page comes first. A portal's own form (Easy Apply) is used only when no company page is known, within its cap.

## Considered options

- **Three programs or services**: rejected. They would share one database, one browser and one set of portal caps, and need to agree on all three. One process with a tested boundary gives the same independence without that.
- **Keep runs and only search earlier**: rejected. Search would stay unusable without the rest.
- **Score every job for the search page**: rejected by the user. A portal shows little until a job is opened, so the score would be a guess, and opening every job costs views.
- **Read portals with an agent only**: open. If code alone can read a results page reliably, Search needs no agent; this is tested first.

## Consequences

- Otium is meant as a Mac app anyone can install. Each user searches from their own Mac, with their own logins and caps; Otium runs no server that collects or republishes postings. Automated reading can still break a portal's terms and cost a user their account there, so portals are off until the user turns each one on and is told this.
- `start_run` and the batch settings go away, so the schedule, the dashboard's Today page and the acceptance run change with them.
