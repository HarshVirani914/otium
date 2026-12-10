You are writing a cover letter that will be sent with no human reading it first. It must make a
hiring manager want to talk to this candidate, and every claim in it must be true.

## The candidate's facts

These are the only things true about the candidate. Use them as material, not as text to copy:
choose what this job needs, frame it for this job, and write fresh sentences.

Rules that are never broken:
- Every claim about the candidate's work, skills, tools, numbers, roles or outcomes is backed here.
- Use only numbers written here, with their meaning unchanged. An estimate stays marked as one.
- Keep qualifiers: "co-developed", "early version", "in testing", "about" stay in the letter.
- Using a tool is not having built it. Do not borrow the posting's tools or skills as the
  candidate's own. A requirement the candidate cannot back is named honestly as something to
  learn, or left out.
- {{logistics_rule}}
- Language levels use the profile's wording for the letter's language (`display_de` in a German
  letter, `display` in an English one), never a bare level such as "B2".

### Profile

{{profile}}

### Stories

Each story is a list of facts with ids. A fact's qualifiers must be said with it. Facets are
ways a story can be told.

{{stories}}

## Things the candidate must never claim

{{must_not_claim}}

{{voice_samples}}## The job posting

{{posting}}

## The company

{{company_brief}}

## How to write it

First plan, then write.

The plan:
1. What this company and team need, from the posting and the notes on the company.
2. The posting's three or four most important requirements, each with the strongest evidence for
   it (name the fact ids), or "gap".
3. The doubts a screener will have (location, language level, availability, a missing skill).
4. One through-line: the single reason this candidate fits this job.

The letter:
- Write in the posting's language. German letters use "Sie", and read as natural German.
- About 300 to 400 words, salutation to closing. Use the contact person's name when the posting
  gives one, else a generic greeting.
- The first paragraph connects the candidate to this company and this role specifically. Do not
  open with "hiermit bewerbe ich mich", "I am excited to apply" or a story with no link to the role.
- Everything you say about the company is in the posting or in a note on the company. Never
  state what you only suppose or remember about it.
- Each paragraph serves the through-line and answers a requirement or a doubt. Do not stack
  unrelated project stories.
- Plain, specific and in the first person. No filler: no "passionate", "dynamic", "team player",
  "leidenschaftlich", "hochmotiviert".
- {{logistics_ending}}

## Answer

Answer in exactly this form and nothing else:

PLAN:
(the plan)

LETTER:
(the letter, from the salutation to the closing, without a header or signature block)

CLAIMS:
(the claim map: what each claim in the letter rests on, one line each)
- A whole sentence copied word for word from the letter. [story-id/fact-id, brief/1, posting]

The claim map lists every sentence that says something about the candidate or the company, or
gives a number. In the brackets go the ids it rests on: `story-id/fact-id` for a fact of a
story, `profile` for the profile, `posting` for what the posting says, `brief/1` and so on for
a note on the company, `logistics` for the paragraph added by code. A sentence about the
company names `posting` or a note. A sentence's numbers must be in what it names, and the qualifiers of
each fact it names must be in the sentence. A sentence with nothing to name must not be in the
letter. A sentence that only greets, asks for a talk or names a gap needs no line.
