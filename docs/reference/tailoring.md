# Tailoring

Tailoring writes a CV and cover letter for one posting. Autopilot, the **CVs** page and `otium cv write`
all use the same code ([`src/tailoring/write.ts`](../../src/tailoring/write.ts)).

## Writing from a base CV

1. Code picks up to three approved [base CVs](../../CONTEXT.md) that fit the posting.
2. The writer, a model, chooses one, puts its lines in order, and writes a headline, a summary and the
   letter. Code takes every line of the CV from the base; the model cannot change one.
3. Code checks the result and refuses:
   - a line the base does not hold, or one under the wrong employer or project
   - a headline that is neither the posting's title nor one of the base's
   - a number, employer, date, skill or tool you never stated
   - a start date, hours, place or permit that differs from your profile
   - web addresses and stock phrases
4. A second model, the judge, reads both against your facts and the posting. It is never the model that
   wrote them.
5. Problems go back to the writer once. If any remain, the job waits under **Needs you** with the list.

The CV and letter follow the posting's language. A German posting gets a German CV once every line of the
base has a German version you approved; until then the CV is wholly in English.

Without an approved base CV nothing is written. A writer that cannot answer fails the step with the reason.

## Logistics paragraph

Code writes the paragraph about your start date, hours, place and permit, in the letter's language, so
the model cannot get it wrong.

| Says | From |
| --- | --- |
| Start date | your earliest start, or your notice period |
| Hours | a student's weekly hours, or full-time. A student marked as free to work full-time now says so for full-time postings |
| Commute, relocation or remote | the posting's place and your profile |
| Work permit | your profile, and only when the posting asks |

## Company brief

Before writing for an application, the agent reads the company's own pages and keeps up to 6 short points,
each with the page it came from. It opens at most 8 pages in 5 minutes. Pages about people, such as
LinkedIn or a team page, are refused. The letter may say about the company only what a point or the
posting says. Documents made on request have no brief.

## The gate

After the documents are built, code decides what becomes of the job:

| Result | When |
| --- | --- |
| Skipped | The fit check found a reason not to apply, or the match is below 60 and more than 2 must-haves are missing |
| Needs you | A check of the documents failed; every reason is listed |
| Goes on | Everything else |

The documents are also read back the way an applicant tracking system would, and one that cannot be read
fails the gate.
