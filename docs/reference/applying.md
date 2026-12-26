# Applying

One job is applied to at a time. The agent fills in the form; the service gives it the documents and
answers, decides when Send may be clicked, and keeps the proof.

## Runbooks

A runbook is a file in [`runbooks/`](../../runbooks) that describes one application system: its hosts, how
it shows a closed posting, how it shows success, the order of uploads and the most pages a form may have.

There are runbooks for Ashby, Greenhouse, JOIN, Lever, Personio, Recruitee, SmartRecruiters,
SuccessFactors and Workday, one for a job board's own form (`board-form`), one for LinkedIn's Easy Apply,
and `generic` for every other form.

Otium prefers the company's own page. A posting from a job board is opened first, its apply button
followed, and the page it leads to decides the runbook. Two postings that lead to the same form are
applied to once. Shortly before the form is filled in, the posting is checked to be still open.

## Documents

The CV, the letter and the documents you uploaded are copied under the names you set into a folder of
their own for that job. The browser can upload only from there. They are also merged into one PDF for
forms with a single upload. A document of yours that cannot be read is left out and named; a CV or letter
that cannot be read stops the job.

## Answers

Each question on a form is answered from the first of these that covers it:

1. An answer you approved, in your answer bank.
2. A field of your profile, such as your address or salary. Your date of birth is given only when the form
   requires it.
3. A rule: where you found the job is answered with where Otium found it, and an optional question about
   diversity or disability with "Prefer not to say".
4. A text the agent writes from your facts. It is recorded with the facts it rests on.

A required question none of these covers stops the job and waits for you. Your answer is kept for the next
form. Every value typed is recorded with its source.

## Sending and proof

The agent must ask before it clicks Send. The service then allows exactly one click, writes down the time
before it happens, and refuses any second one. A job whose click happened is never sent again, also after
a crash. In practice, Send is refused.

An application counts as sent only with proof:

| Proof | What it is | Result |
| --- | --- | --- |
| Strong | The system's own success page, or a confirmation mail | Applied |
| Medium | Wording that confirms it, or the job listed as applied, on the job's own site with the form gone | Applied |
| Weak | Only the agent says so | Unconfirmed: the mailbox is read every 30 minutes for 24 hours, then the job waits for you |

The confirmation page and a picture of it are kept.

## LinkedIn Easy Apply

LinkedIn is only read, with one exception: Easy Apply on the posting being applied to, when there is no
link to the company's own page. There the agent may fill in the dialog, upload that job's own documents,
and send once cleared. Messages, profiles, the network and other postings are refused.

## Needs you

A job stops and waits for you at a CAPTCHA, a login only you can do, a required question without an
answer, or a page Otium does not know. It keeps its browser tab open, and you get a notification unless
silent mode is on.

**Open the form** brings the tab to the front, and the agent leaves it alone. **Done, carry on** hands it
back, and the agent goes on from there. If you walk away, the other jobs go on after an hour.
