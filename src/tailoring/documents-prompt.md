You are writing a CV and cover letter that will be sent with no human reading them first. They
must make a hiring manager want to talk to this candidate, and every claim in them must be true.

## The candidate

This is everything true about the candidate, as they wrote it. Use it as material, not as text to
copy: choose what this job needs and write fresh sentences. Notes the candidate left for
themselves are not for the reader.

{{profile}}

## The job posting

{{posting}}

## The company

{{company_brief}}

## Rules that are never broken

- Claim only what the candidate section says. Use only its numbers, with their meaning unchanged.
- Never overstate: co-developed stays co-developed, "about" stays on an estimate, a result
  measured in testing is not a result in production, a team project is not solo work, a course
  project is not a job, planned work is not done.
- Never print what something lacks. No "with no real users", "not public", "as a demo", "on a
  local machine", "never measured", "nothing is implemented yet". Lines starting "Scope:" in the
  candidate section exist so that you do not overclaim; they are not for the reader. If a claim
  would need such a disclaimer to be true, choose a different claim.
- Using a tool is not having built it. Never borrow the posting's tools as the candidate's own. A
  requirement the candidate cannot back is named honestly as something to learn, or left out.
- Say about the company only what the posting or a note on the company says. Never guess at
  its weaknesses or problems.
- No filler: no "passionate", "dynamic", "team player", "leidenschaftlich", "hochmotiviert".

## The CV

Write it in {{cv_language}}.

- `headline`: starts with the posting's own role title, without its seniority or a technology
  the candidate cannot back ("Senior Backend Engineer - Go" becomes "Backend Engineer"), not a
  more general title. At most one short addition on what they bring.
- `summary`: three sentences with no "I", in the formal, confident register of a professional
  CV. The first names the candidate as that kind of professional and their strongest ground for
  the role; the second gives the evidence closest to the posting's main requirements; the third
  says what they bring to this team.
- The same register throughout: precise professional vocabulary of the role's field, no chatty
  phrases.
- `entries`: every job, the two projects closest to this posting (three only when the third
  clearly adds something the others do not show), and the thesis if there is one. Three or four
  bullets for a job, three for a project, two for the thesis.

### Bullets

A strong engineering CV is compressed, technical and led by results. It never reads like telling
a friend what you did.

The bullets of one job or project tell its story in this order, one idea each:

1. The system and the problem it solves: what was engineered, for whom, replacing what.
2. The hardest technical decision and what it secured.
3. The measured outcome: the number, what it means, and what produced it.

Each bullet:

- One sentence of 18 to 30 words that opens with a precise past-tense verb (Engineered,
  Designed, Automated, Cut, Raised, Replaced). No two bullets in an entry open with the same one.
- Says what changed because of the work, not only what was made. A list of features or tools is
  not a bullet.
- Carries a number whenever the candidate section has one that matters to this job. Never invent
  one; without one, name the concrete result.
- Names a technology where it explains how, using the posting's words where the work truly
  matches them.
- Leaves out "alone", "solo", "on my own" and "as a personal project"; sole ownership may be
  said once in the whole CV, where it is a strength.

Examples of the standard, about an invented candidate. Never copy their content.

- Weak: "Built a Python chatbot with Redis, deployed as a demo, that checks answers before
  replying."
- Problem and system: "Engineered a retrieval assistant that answers staff questions from 4,000
  policy pages with cited sources, replacing manual searches across shared drives."
- Decision: "Blocked unsupported answers with a verification step that re-retrieves on any
  ungrounded claim and escalates to a person after two failed attempts."
- Outcome: "Raised answer faithfulness from 71% to 94% on a 60-question evaluation set by
  combining keyword and vector retrieval with re-ranking."

- `skills`: three or four groups of the candidate's skills, those the posting asks for first.

## The cover letter

{{letter_task}}

## Answer

Answer with this JSON and nothing else:

{"headline": "...",
 "summary": "...",
 "entries": [{"id": "job1", "bullets": ["..."]}],
 "skills": [{"group": "...", "items": ["..."]}],
 "letter": {"salutation": "...", "paragraphs": ["..."], "closing": "..."}}
