# The dashboard

The review UI at `http://127.0.0.1:6090` (`otium open`). It is local: nothing in it is reachable
from another site.

## Pages

| Page | What it is for |
| --- | --- |
| **Jobs** | The first page: every job found, with the open one beside the list. Search, filters, saved searches and links; make a CV for a job or apply to it. |
| **Jobs, one at a time** | The jobs of the current search, one filling the page. **Travel through them** on the Jobs page opens it. |
| **Jobs, Saved searches** | What you are looking for, what happens with a match, what rules a job out, and where Otium looks. **Edit searches** on the Jobs page opens it. |
| **Applications** | Every application, yours and Otium's, with how far each got: Found, Written, Sent, Arrived, Answered. The open one sits beside the list. Answer what a form asks, place employers' mails, apply to one job by its link, add one you made, or export them all. |
| **CVs** | **Base CVs** are the ones you approve and every CV is made from. **Make one for a job** writes a CV and letter for any posting and sends nothing. **Who writes and checks** holds the models for both. |
| **Profile** | What Otium knows about you, one part at a time: work, studies, skills, how to reach you, what forms ask, documents, and accounts and mail. |
| **Autopilot** | How Otium applies by itself: only when you ask, for practice, or for real. How many a day, on which days, how well a job must match, what comes next and what it took. |
| **Settings** | Only what concerns the app itself: which parts are on, this Mac, notifications and your data. |

On a first start the dashboard opens the [guided setup](#guided-setup) instead.

The header of Jobs shows the day: the sun stands where the time is between 6:00 and 20:00, each
application sent today is a mark along the hours, and the words say how many went out and what
waits for you. The button at its right says on every page what Autopilot is doing.

The dashboard is light by day and dark from the evening on. **Light or dark** in Settings makes it follow
your Mac instead, or keeps it light or dark; the choice is kept in that browser.

Stop everything with `otium stop` or the menu
bar item (the dashboard cannot stop the services it is served by).

## Guided setup

You pick what Otium should do, finding jobs, writing CVs and letters, sending applications or any
mix, and see only the steps those need. Finding jobs alone needs one search and nothing else.

| Step | What it does |
| --- | --- |
| What you are looking for | Makes your first saved search, and Otium starts reading. |
| Who writes, and who checks | Claude Code or a model server on this Mac for both; the other programs are on the CVs page. |
| The CV you have | Reads a PDF, Word or text file into your profile. You tick what is true; a line with something your CV does not say starts unticked and says what. |
| Your first CV | Drafts a base CV, which you read, change and approve. |
| What every form asks | Your details, when and where you can work, your pay, and two questions employers often ask. |
| Your mailbox | Signs in to it at once, so that a wrong password shows here. |
| Who fills in the forms | The agent Otium starts, and adding Otium to it. |

**Do this later** skips a step, **Finish later** leaves the setup, and both keep your place. At the
end you choose how Otium begins; **Practise first** is chosen already, and sending real applications is asked once
more. **Go through the setup again** in Settings opens it at any time; it shows what is there and changes
only what you change.

## One job at a time

**Travel through them** on the Jobs page shows the jobs of the search you have open, one filling the
page at a time. Each has a button and a key:

| Key | Does |
| --- | --- |
| H | Hides the job, as on the Jobs page. |
| C | Has a CV and letter written and goes on. If the job has them already, it opens them instead. |
| A | Opens the documents and the application. Sending asks the same second question as the Jobs page. |
| R | Opens the whole posting. |
| Z | Takes back the last step. |
| Left and right arrow | Go back or on without changing anything. |

Undo brings a hidden job back and stops documents that are still being written. Finished documents are
opened, not deleted: you remove them there. An application you have sent off cannot be undone here;
it is on the Applications page. **Keys are on** turns the letter and arrow keys off, for example if you
use speech input. Reloading the page keeps your place, and nothing moves if your system asks for less motion.

## Saved searches

Each search has its own tab: the job titles to type into a job site, the title words a job must
have, words that leave one out, places, kind of job, ways of working and how recently posted. As you
change it, the page says how many of the open jobs it would fit and what leaves the others out, before you
save. Changes to a search wait for **Save changes**.

- **What happens with a match?** Only show it to you, or show it and let Autopilot apply to the good
  ones. A search can keep part of the day's applications for itself.
- **Level** does not leave a job out; Autopilot ranks jobs of another level lower. A job that does
  not say where it is worked is kept.
- **In every search, leave out a job that** holds the rules for all of them, such as the most German
  a job may ask for. These save by themselves.
- **Where Otium looks** lists the job sites, the Bundesagentur and companies' own pages, how often
  each is read and what went wrong. An agent reads the job sites, by itself only while Autopilot is on.
  **Search now** reads them all at once. Paste a careers page to add a
  company; you see its jobs before you add it. How often and how many pages are read is folded below.

A search saved from the job list keeps that list's filters and only shows jobs.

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
- **Write it in German too** puts its lines into German once. Read them under **German**, change
  what you like and approve them with the rest. Jobs posted in German then get a German CV; while a
  line has no German, they get the whole CV in English.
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

## Autopilot

- **Only when I ask** sends nothing by itself. **Practise first** fills in everything and stops
  before Send. **Send by itself** sends real applications, so the page asks you once more first.
- **At most a day**, **On these days** and **Only jobs that match at least** save by themselves. While
  you move the last one, the page says how many of the waiting jobs match that well.
- **Next in line** shows the ten jobs it would take next. **Skip** hides a job from it and from your
  list; **Put it back** undoes that.
- **Search and apply now** does one round at once, also while Autopilot is off.
- The marks along the header are the day's places. One is filled when an application went out, and
  while an unfinished job holds it.

The pace, and what each job site allows, are folded below the limits.

## In the menu bar

The [Mac app](reference/running.md#the-mac-app) shows this small page (`#menu-bar`) under its sun: how the
day stands, the first job that needs you, how many jobs are in line, and **Pause**. **Go on** asks once
more when real applications would go out again. Settings, This Mac, has the app's two switches, starting
at login and showing the sun; a browser does not show them.

## Settings

- **What Otium does for you** switches finding jobs, writing CVs and letters, and sending
  applications on or off. A part that is off disappears from the dashboard and does no work, whoever asks;
  nothing is deleted. Autopilot needs all three. Where switching a part on would let applications out
  again, you are asked first.
- **This Mac** holds the look, the days Otium starts by itself, the agents, the model your agent uses
  and the time zone.
- **Tell me when a job needs me** sets when notifications stay quiet.
- **Your data:** **Back up now** copies the database into the folder `backup` of your data directory.
  Passwords are in the Keychain and not in the copy, nor are your PDFs. Keys and passwords are shown only as stored or
  missing, and every change to a setting is listed with who made it.

Every other setting is on the page of what it changes: searches and job sites under Jobs, when to
follow up under Applications, the models under CVs, accounts and mail under Profile.

A change is checked before it is saved, and a refused change saves nothing. A setting the services
read only at start says that it needs a restart.

The same settings are in the terminal as `otium settings` ([reference](reference/settings.md#settings)).
