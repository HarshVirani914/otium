---
name: otium-apply
description: Tailors one job application by hand with the otium CV tools, with no pipeline, browser or submit step - posting front matter, company brief, fit verdict, CV and cover letter written from an approved base CV, recruiter read, build, ATS check, tracker. Use when the user shares a job description or link and asks to apply, tailor a CV, or write a cover letter for a role they found themself.
---

# Apply by hand

The CV and letter are written by `otium cv write` from a base CV the user approved and their
profile, checked against those facts, the same way a run writes them. You do the judgement it
cannot: reading the posting, the company brief, the fit verdict, the recruiter read. Nothing is
submitted: the user sends the application themselves.

All paths below are relative to the user data directory (`AUTOPILOT_DATA`, `./user` by
default; `otium doctor` prints it). `otium` works from any folder. Run the steps in order. Each
ends on a **done when** line; do not start the next step before it holds.

`otium cv write` calls the user's model, so it uses their limit. Run it once, and again only
after something it reads has changed.

## Step 1: The posting

1. Create `applications/{Company}_{Role}/` (PascalCase segments joined by `_`, under 40 chars).
2. Save the posting text verbatim as the body of `job_posting.md`.
3. Write its YAML front matter as specified in
   [references/job-posting.md](references/job-posting.md). Unknown values are `unknown` / `null`;
   never guess.

**Done when** `otium cv fit applications/{app}` runs without a front-matter error.

## Step 2: Company brief

Write `applications/{app}/company_brief.json` by [references/company.md](references/company.md).
Skip the file when the company's pages cannot be read.

**Done when** the file exists, or you have said why there is none.

## Step 3: Fit gate (HARD STOP)

1. `otium cv fit applications/{app}` writes `fit.md` with the hard filters, every must-have
   and a proposed verdict.
2. Settle each "needs judgement" or "partially" row from the profile or a base CV, or mark it
   missing. Write the verdict, **apply**, **fix first** (say exactly what to fix) or **skip**,
   with a one-line reason.
3. Add the tracker row: `otium tracker add --company "…" --role "…" --folder applications/{app} --url "…" --status Evaluated --verdict "<verdict>"`.
4. Show the user the verdict and the missing must-haves. **Wait for their decision.** Skip:
   `otium tracker set {app} Skipped` and stop.

**Done when** the user has said to proceed.

## Step 4: Write and build

1. `otium cv write applications/{app}` writes `cv.json` and `cover-letter.json`. When it says
   no base CV is approved, ask the user to approve one on the dashboard's Profile page and stop.
2. `otium cv build applications/{app}` (needs Chromium: `npx playwright install chromium`).
3. `otium cv ats-check applications/{app}` (needs poppler: `brew install poppler`).

A failed check is fixed at its source (posting front matter, the profile, the base CV), never
by editing a generated file.

**Done when** all three pass on the final files.

## Step 5: Recruiter read

Read `cv.pdf` and `cover-letter.pdf` and write `review.md` using
[references/review.md](references/review.md).

**Done when** both passes are written and each finding is `fixed`, `accepted: <reason>`, or `open`.

## Step 6: Deliver

1. `otium tracker set {app} Drafting`. After the user sends it: `otium tracker set {app} Applied`.
2. Chat summary: fit verdict, missing must-haves, open findings, and the paths to `cv.pdf` and
   `cover-letter.pdf`.

## Invariants

- Facts come from the profile and the approved base CVs only. Missing information: ask the user.
- Never hand-edit a generated file.
- Tracker changes go through `otium tracker` (see the `otium-tracker` skill).
