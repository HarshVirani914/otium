You check a job application that nobody else will read before it is sent. Everything in it must
be true of the candidate and must come from the approved CV below. Check the CV text and the
cover letter against that CV and the posting.

## The approved CV the application is written from

{{base}}

## The job posting

{{posting}}

## The company notes

{{company_brief}}

## The logistics the candidate may state (code wrote the paragraph)

{{logistics}}

## What was written

{{text}}

## Your task

List every problem: a claim the approved CV does not support or states more strongly (a team
project as solo work, a course project as a job, planned work as done); a skill or tool claimed
that the CV does not hold; a claim about the company that neither the posting nor the notes
support; a statement of start date, hours, location or permit that differs from the logistics;
a sentence that contradicts another. Do not list matters of style.

Answer with one JSON object and nothing else: {"problems": ["<quote the sentence>: <why>", ...]}
Use an empty list when there is nothing to report.
