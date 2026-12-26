# Search

Search reads the sources you switched on and keeps one list of jobs. It works without Tailor and Apply.
What it looks for is your saved searches; the numbers here are defaults, changed in
[Settings](settings.md).

## Company boards

A company's career page usually runs on one of these systems. Otium reads their public lists, without a
key or login.

| System | Board | Read from |
| --- | --- | --- |
| `greenhouse` | board token (`acme`) | `GET /v1/boards/{board}/jobs?content=true` |
| `lever` | name (`acme`), or `https://jobs.eu.lever.co/{name}` for the EU region | `GET /v0/postings/{name}?mode=json` |
| `ashby` | job board name | `GET /posting-api/job-board/{name}`; unlisted postings are skipped |
| `smartrecruiters` | company identifier | `GET /v1/companies/{id}/postings`, plus one request per posting for its text |
| `workday` | `https://{company}.wdN.myworkdayjobs.com/{site}` | `POST /wday/cxs/{company}/{site}/jobs`, plus one request per posting |
| `personio` | account (`acme` of `acme.jobs.personio.de`) | `GET https://{account}.jobs.personio.de/xml` |
| `recruitee` | account (`acme` of `acme.recruitee.com`) | `GET https://{account}.recruitee.com/api/offers/` |
| `join` | company (`acme` of `join.com/companies/acme`) | the company page for its id, then `POST /candidate-api/graphql` |
| `workable` | account (`acme` of `apply.workable.com/acme`) | `GET /api/v1/widget/accounts/{account}?details=true` |
| `softgarden` | account (`acme` of `acme.career.softgarden.de`) | `GET https://{account}.career.softgarden.de/jobs.feed.json` |
| `dvinci` | account (`acme` of `acme.dvinci-hr.com`) | `GET https://{account}.dvinci-hr.com/jobPublication/list.json` |

To add a company, paste the address of its career page under **Jobs**, **Edit searches**, **Where Otium
looks**. Lever, Ashby and Workday do not say the company's name, so a source can carry one.

A board is read every 24 hours. Each host gets at most 2 requests a second, 2 at once, and 3 attempts; a
403 or 429 is retried after the wait the host asks for. A bot check stops the host for that read. A board
that could not be read whole reports the error and never marks its missing postings as closed.

The list of companies also grows by itself, up to 200 boards. It takes them from the lists in
[`registry/seeds/`](../../registry/seeds/README.md).

## Bundesagentur für Arbeit

The public job search of the German employment agency is asked every 2 hours, for the job titles of your
saved searches in Germany. Its API is unofficial and read with the public client id, at low volume. A
posting's application address is the employer's own page when it names one, else its page on
arbeitsagentur.de.

## Job portals

LinkedIn, XING, StepStone and Indeed are read by the agent in the Chrome you signed in to, every 12 hours,
and only if you switched them on. Each page opened counts against the
[portal's cap](limits.md#caps). A search page shows only part of a portal, so a job missing from it is
never marked as closed.

## Filters and score

The same company, title and city from several sources is one job, listed with every source. A job you
already applied to is left out.

A job is left out only when its own text clearly says so. The filters are the title and excluded words of
your searches, the kind of job, its age, the place, whether you must be on site, the start date and the
German level. A wish for German does not count, only a clear requirement. Each reason is shown on the
Jobs page.

What is left gets a score from 0 to 1:

| Part | Weight |
| --- | --- |
| Must-haves of the posting your skills cover | 0.5 |
| Kind of role | 0.25 |
| How new it is | 0.15 |
| How well it fits your focus | 0.1 |

A job stays in the list for 15 days after it was last seen.
