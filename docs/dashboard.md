# The dashboard

The review UI at `http://127.0.0.1:6090` (`otium open`). It is local: nothing in it is reachable
from another site.

## Pages

| Page | What it is for |
| --- | --- |
| **Jobs** | The first page: every job found, with the open one beside the list. Search, filters, saved searches and links; make a CV for a job or apply to it. |
| **Applications** | Every application, yours and Otium's, with how far each got: Found, Written, Sent, Arrived, Answered. The open one sits beside the list. Answer what a form asks, place employers' mails, apply to one job by its link, add one you made, or export them all. |
| **CVs** | **Base CVs** are the ones you approve and every CV is made from. **Make one for a job** writes a CV and letter for any posting and sends nothing. **Who writes and checks** holds the models for both. |
| **Profile** | What Otium knows about you, one part at a time: work, studies, skills, how to reach you, searches, what forms ask, documents, and accounts and mail. |
| **Autopilot** | Whether Otium applies by itself, practises or is off, what it waits for, how much of the daily number is used, and its latest jobs. Open a job for its history and decisions. |
| **Settings** | Everything else you can change, in four views. |

The header of Jobs shows the day: the sun stands where the time is between 6:00 and 20:00, each
application sent today is a mark along the hours, and the words say how many went out and what
waits for you. The button at its right says on every page what Autopilot is doing.

The dashboard is light by day and dark from the evening on. Settings, Advanced, Look makes it follow
your Mac instead, or keeps it light or dark; the choice is kept in that browser.

Stop everything with `otium stop` or the menu
bar item (the dashboard cannot stop the services it is served by).

## Applications

The four views are **Everything**, **Needs you**, **Sent** (out, and no answer yet) and **Answered**.
What an application says of itself:

| Word | What it means |
| --- | --- |
| Needs you | It cannot go on without you |
| In progress | Otium has taken it up; nothing is sent |
| No proof yet | It was sent, and neither the site nor a mail has confirmed it |
| Arrived | The site's confirmation page or the company's mail says it is in |
| Answered | The company wrote back |
| Skipped | You or Otium passed on it |

**Status, dates and notes** is yours to change: the status, contacts, notes, a follow-up date and a
deadline. **Full record** holds every step the job took and what was decided on it.

### When a job needs you

- **A question your answers do not cover:** answer it there and press **Answer and carry on**. The
  answer is saved and the job goes on in one step. Take the tick from **Use this answer whenever a
  form asks it** to use it for this job only.
- **A step only you can do,** such as a CAPTCHA or a login: **Open the form**, do your part, then
  **Done, carry on**, with a note if Otium needs one.
- **The checks failed:** the reasons are grouped under the cover letter, the CV and what to know
  before sending. Such a job is never sent as it is.

**I applied myself** and **Skip this job** end it either way. A job keeps its progress, including
whether Submit was clicked, so it is never sent twice.

## CVs

Otium writes a CV only from a base CV you have approved, and picks the closest one for each job.
Until you approve one, the page says so and nothing can be written.

- **Draft** one for a kind of job; it is written from your profile only. Read it as a page, use
  **Change the wording** where you like, then **Approve this one**.
- Changing an approved one makes a new draft. The approved one stays in use until you approve the
  draft.
- **Take back my yes** stops Otium from writing from it.

An open job under Jobs says how many of the posting's keywords your closest base CV has, and which
it does not have. Reading that uses no model.

**Who writes and checks** is the only place in the dashboard where the writer and the checker are
chosen. The checker must be another model than the writer.

## Profile

CVs, letters and forms use what stands here, and nothing else. Changes to the facts wait for **Save
changes**, also while you look at another page; answers, documents, accounts and the mailbox save by
themselves.

- **Skills** shows beside each one how many of this week's jobs that fit your searches name it. It is
  counted without a model.
- **What forms ask** holds pay for each kind of job, your address, when and where you can work, and
  the answers you gave before. A question a job still waits for stands above all of it.
- **Accounts and mail** lists the accounts Otium opened on company sites. **Show** or **Copy** gets a
  password only when you press it, and a shown one hides again after 30 seconds. The mailbox is set
  up below them; its password goes into your Keychain and is never shown again.

## Settings

| View | What is in it |
| --- | --- |
| **Search** | The roles you want, words that rule a job out, places and the German level a posting may ask for, with the rest under More rules. |
| **Job sources** | One row a source with what its last read gave, its state and its switch, and the job board searches. |
| **Applying** | Autopilot's daily number, days and lowest score. Watched companies, notifications and agents are folded below. |
| **Advanced** | The model endpoint, scoring and limits, keys and passwords (shown only as stored or missing), and every change with who made it. |

A change is checked before it is saved, and a refused change saves nothing. A setting the services
read only at start says that it needs a restart.

The same settings are in the terminal as `otium settings` ([reference](reference/settings.md#settings)).
