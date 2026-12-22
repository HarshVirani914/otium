# review.md

Read the built `cv.pdf` and `cover-letter.pdf` (the PDFs, not the JSON) twice. Write
`applications/{app}/review.md`:

```markdown
# Review — {Company}: {Role}

## Pass 1 — Screener ({screener.who from job_posting.md}), 40 seconds

- What I conclude about this candidate in one sentence:
- Would I reject? Why / why not:
- Each worry from the JD front matter, answered by the documents? (worry → where it is answered, or "not answered")
- Unclear, implausible, or irrelevant to this job:

## Pass 2 — Hiring manager / tech lead

- The claim I would doubt or ask about first:
- Anything overstated:
- Anything strong that is buried too low:

## Findings

| # | Finding | Fix (posting, profile or base CV) | Status |
|---|---|---|---|
```

Rules for the passes:

- Pass 1 reads only what a screener reads: headline, profile summary, the first bullet of
  each entry, the letter's first paragraph, the logistics paragraph.
- A screener worry that no document answers is a finding.
- "Irrelevant" = a project or bullet that does not support the job's main must-have.
- A fix changes the posting's front matter, the profile or a base CV, then `otium cv write`
  runs again; status is `fixed`, `accepted: <reason>`, or `open` (needs the user: a fact or a
  change to a base CV).
