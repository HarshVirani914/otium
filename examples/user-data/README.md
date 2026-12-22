# User data directory (example)

Everything personal that otium reads or writes lives in one directory, named by
`AUTOPILOT_DATA` (default `user/` in the repository, which git ignores). This folder is
a complete one for a fictional person, Alex Muster. Copy it and replace Alex with you:

```bash
cp -R examples/user-data user
```

| Path | What it holds |
| --- | --- |
| `profile/profile.json` | Your facts: contact details, education, experience, skills, availability (location, start date, hours) and form details. Setup keeps it as your profile in `otium.db`; after that you change the profile on the dashboard, and this file is only an import and an export |
| `applications/<Company_Role>/` | One folder per job: the posting, fit notes, the tailored CV and letter (JSON and PDF) |
| `otium.db` | Every application and its status, created on first use. An `applications/tracker.yml` from an older version is imported once and renamed `tracker.yml.imported` |
| `answers.yml` | Answers to screening questions, taken into the answer bank once; from then on you change them on the Answers page |
| `documents/` | The example person's documents, for seeding a database to try things out. Upload yours on the Documents page |
| `pipeline.yml` | Time zone, per-site caps, pacing and the account address for company portals |

The profile and answers are read into the database once; after that you change them in the dashboard.

Facts about you come only from what is kept there: CV and letter text they do not back is refused, and form answers name the entry they came from.

Try the CV tools on your copy before you change anything (they write into the
application folder, so not on `examples/`):

```bash
AUTOPILOT_DATA=user node src/cv/main.ts fit applications/ExampleCorp_WerkstudentAI
```

`fit`, `write`, `build` and `ats-check` each take an application folder; `write` needs an approved base CV.
