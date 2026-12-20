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
| `stories/` | One story card per project or job: what you did, how, and the true numbers. See `stories/README.md` |
| `evidence/<story>.yml` | The same stories as evidence: single facts with their numbers and qualifiers, the ways each story can be told, and what must not be claimed. Read in with `otium import_stories` |
| `library/bullets/<story>.yml` | Approved CV bullets per story card, in English and German |
| `library/summaries.yml`, `library/cover-letter-blocks.yml` | Approved CV summaries and cover-letter paragraphs |
| `library/provisional.yml` | Bullets and blocks the agent proposed; you promote or reject them in the morning review |
| `config/selection.yml` | Angles (which experience, projects and summary a kind of role gets), letter rules and the truth check's own rules (`truth.banned`, `truth.months`) |
| `config/synonyms.yml` | Skill names that mean the same thing, for matching postings |
| `applications/<Company_Role>/` | One folder per job: the posting, fit notes, the tailored CV and letter (content YAML and PDF) |
| `otium.db` | Every application and its status, created on first use. An `applications/tracker.yml` from an older version is imported once and renamed `tracker.yml.imported` |
| `answers.yml` | Answers to screening questions, taken into the answer bank once; from then on you change them on the Answers page |
| `documents/` | The example person's documents, for seeding a database to try things out. Upload yours on the Documents page |
| `pipeline.yml` | Time zone, per-site caps, pacing and the account address for company portals |

The profile, story cards and answers are read into the database once; after that you change them in the dashboard.

Facts about you come only from what is kept there: the truth check rejects CV and letter text
they do not back, and form answers name the entry they came from.

Try the CV tools on your copy before you change anything (they write into the
application folder, so not on `examples/`):

```bash
AUTOPILOT_DATA=user node src/cv/main.ts fit applications/ExampleCorp_WerkstudentAI
```

`fit`, `select`, `check-truth`, `build` and `ats-check` each take an application folder.
