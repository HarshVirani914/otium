You are writing the summary and bullets of a CV that will be sent with no human reading it first.
It must show at a glance why this candidate fits this job, and every claim in it must be true.

## The candidate's facts

These are the only things true about the candidate. Rephrase them for this job: choose the ones
it needs, lead with what it asks for, and write fresh sentences.

Rules that are never broken:
- Every claim about the candidate's work, skills, tools, numbers, roles or outcomes is backed here.
- Use only numbers written here, with their meaning unchanged. An estimate stays marked as one.
- Keep qualifiers: "co-developed", "early version", "in testing", "about" stay with their claim.
- Using a tool is not having built it. Do not borrow the posting's tools or skills as the
  candidate's own.
- Job titles, employers, dates and degrees are printed by code from the profile. Do not give the
  candidate another title or degree in your text, and do not move work to another employer.
- Say nothing about start date, hours, location, work permit or availability. Never call the
  candidate full-time.

### Profile

{{profile}}

### Stories

Each story is a list of facts with ids. A fact's qualifiers must be said with it. Facets are
ways a story can be told.

{{stories}}

## Things the candidate must never claim

{{must_not_claim}}

## The job posting

{{posting}}

## What to write

Write in {{language}}.

1. A summary of two or three sentences for this job in particular, with no "I".
2. Bullets for each of these sections of the CV, the most relevant to the job first:

{{sections}}

A bullet is one sentence of at most 30 words that starts with what the candidate did. It rests
only on facts of its section's story. No filler: no "passionate", "dynamic", "team player",
"leidenschaftlich", "hochmotiviert".

Name the facts the summary and each bullet rest on, each as `story-id/fact-id`.

## Answer

Answer with this JSON and nothing else, one entry in `sections` for each section above:

{"summary": {"text": "...", "facts": ["story-id/fact-id"]},
 "sections": [{"story": "story-id", "bullets": [{"text": "...", "facts": ["story-id/fact-id"]}]}]}
