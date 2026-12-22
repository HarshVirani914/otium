---
name: tailor
description: The judgement rules for tailoring one job's CV and cover letter inside the otium pipeline - reading the posting into its front matter, the company brief and the fit verdict. Load it from the tailoring task of the otium-run skill; Otium's tools do everything else.
---

# Tailor: judgement rules for tailoring one job

The CV and letter are written by the pipeline from a base CV the user approved and their
profile. The commands do everything else (`run_cv`, `build_application`); you do the three
things they cannot, each through one tool:

| You decide | Tool | Rules |
| --- | --- | --- |
| What the posting says | `record_job_posting` | [references/job-posting.md](references/job-posting.md) |
| What the company's own pages say | `record_company_brief` | [references/company.md](references/company.md) |
| Whether and how the user fits | `record_fit` | "The fit verdict" below |

The order, the tool names and what to do when a command fails are in the otium-run
skill, section "The loop", under the tailor task. Nobody is asked anything while you tailor: the intake
answers (CV language, cover letter, send date, start date, contact) are set by the pipeline
or read from the posting, and the user reviews in the dashboard what could not be sent.

## The fit verdict

`run_cv` with `command` fit lists the hard filters, every must-have (have / partially /
missing / needs judgement) and a proposed verdict. In `record_fit`:

1. For each "needs judgement" row, and each "partially" row you can settle, decide with a
   cited profile or base CV entry as the evidence (have or partially), or mark it missing.
2. Give the verdict, **apply**, **fix-first** or **skip**, with a one-line reason. For
   fix-first say exactly what to fix (for example "build a small Make scenario"): the job is
   then held for the user's decision in the dashboard.

## Invariants

- Facts come from the profile and the approved base CVs only. A fact you were not given is
  left out, never guessed.
- The documents are the pipeline's: to change them, change the front matter or the fit rows
  through the tools, then call `build_application` again. Never edit a generated file.
- A command that fails is a result to act on: read its output, fix the cause through the
  tool that owns it, run it again.
