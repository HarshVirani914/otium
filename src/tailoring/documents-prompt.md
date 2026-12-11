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
- Keep limits: "co-developed", "early version", "in testing", "about", "course project" stay with
  their claim. A team project is not solo work, a course project is not a job.
- Using a tool is not having built it. Never borrow the posting's tools as the candidate's own. A
  requirement the candidate cannot back is named honestly as something to learn, or left out.
- Say about the company only what the posting or a note on the company says.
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

Each bullet proves something. Say what was achieved (X), how it is measured or what shows it
worked (Y), and how the candidate did it (Z): "Cut deployment time from about 15 minutes to 2 by
building an AWS pipeline that tests and releases every merged change without manual steps".

- One full sentence of 25 to 40 words that reads as a person describing their work, with the
  reason or consequence in it. Never a short label such as "Wrote 178 unit tests".
- Choose and angle each bullet for this posting: lead with the work that answers its main
  requirements, and use its words where the candidate's work truly matches them.
- Y is a number from the candidate section when there is one. When there is none, name the
  concrete result: who uses it, what it replaced, what no longer goes wrong. Never invent one.
- Do not open two bullets of an entry the same way, and do not squeeze unrelated facts into one.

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
