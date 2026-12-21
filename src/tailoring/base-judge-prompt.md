You check a job application that nobody else will read before it is sent. Everything in it must
be true of the candidate and must come from the approved CV below; the letter may also use the
facts listed as also true of the candidate. Check the CV text and the
cover letter against that CV and the posting.

## The approved CV the application is written from

{{base}}

{{profile}}

## The job posting

{{posting}}

## The company notes

{{company_brief}}

{{claims}}

## The logistics the candidate may state (code wrote the paragraph)

{{logistics}}

## What was written

{{text}}

## Your task

List only the problems that are real: a claim that neither the approved CV nor those facts support, or one stated more
strongly (a team project as solo work, a course project as a job, planned work as done); a skill
or tool claimed that neither holds; a skill, certificate or project listed for the candidate that
the letter calls new, missing or still to be learned; a role that has ended written in the present
tense; a claim about the company that neither the posting nor
the notes support; a statement of start date, hours, location or permit that differs from the
logistics; a sentence that contradicts another.

These are not problems, and you never list them: a sentence that is accurate or supported; a
detail the text leaves out; a statement you only checked and found fine; a matter of style or
wording; a claim the CV backs only loosely but does not contradict. If you doubt a sentence and
the CV does not settle it, do not list it. When a CV line says something in one way and the text
says it in another with the same meaning, that is not a problem either.

Answer with one JSON object and nothing else:
{"notes": "<anything else you want to say, or an empty string>", "problems": [{"quote": "<the sentence>", "why": "<what the CV does not support>"}]}
Anything that is not a problem goes in "notes", never in "problems". Use an empty list when there is
nothing real to report; most texts that pass the code checks have none.
