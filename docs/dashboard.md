# The dashboard

The review UI at `http://127.0.0.1:6090` (`otium open`). It is local: nothing in it is reachable
from another site.

## Pages

| Page | What it is for |
| --- | --- |
| **Jobs** | The first page: every job found, with the open one beside the list. Search, filters, saved searches and links; make a CV for a job or apply to it. |
| **Applications** | **All** holds every application, yours and Otium's: search and filter, open one to change its status, contacts, notes and dates, or export them all. **Needs you** holds the jobs that wait for you: a failed check, or a step only you can do. |
| **CVs** | **Base CVs** are the ones you approve and every CV is made from. **Make one for a job** writes a CV and letter for any posting and sends nothing. |
| **Profile** | **About you** is what every CV and cover letter is written from. **Answers** holds screening questions and your saved answers. **Documents** holds the PDFs sent with applications. |
| **Autopilot** | Whether Otium applies by itself, practises or is off, what it waits for, how much of the daily number is used, and its latest jobs. Below, the applications you asked for. Open a job for its history and decisions. |
| **Settings** | Everything else you can change, in five views. |

The header of Jobs shows the day: the sun stands where the time is between 6:00 and 20:00, each
application sent today is a mark along the hours, and the words say how many went out and what
waits for you. The button at its right says on every page what Autopilot is doing.

The dashboard is light by day and dark from the evening on. Settings, Advanced, Look makes it follow
your Mac instead, or keeps it light or dark; the choice is kept in that browser.

Stop everything with `otium stop` or the menu
bar item (the dashboard cannot stop the services it is served by).

## Needs you

Each job says why it waits.

- **The gate's checks failed:** the reasons are grouped under the cover letter, the CV and what
  to know before sending. Such a job is never sent as it is: apply yourself, or **Skip** it.
- **Needs you:** something only you can do, such as a CAPTCHA or a login. **Open in the agent's
  browser**, do your part, then **Hand back** with an optional note. **Skip** drops the job.

A flagged job keeps its progress, including whether Submit was clicked, so it is never sent twice.

## Settings

| View | What is in it |
| --- | --- |
| **Search** | The roles you want, words that rule a job out, places and the German level a posting may ask for, with the rest under More rules. |
| **Job sources** | One row a source with what its last read gave, its state and its switch, and the job board searches. |
| **Applying** | Autopilot's daily number, days and lowest score. Watched companies, document writing, notifications and agents are folded below. |
| **Accounts** | The mailbox, portal accounts, and keys and passwords. Keys are shown only as stored or missing. |
| **Advanced** | The model endpoint, scoring and limits, and every change with who made it. |

A change is checked before it is saved, and a refused change saves nothing. A setting the services
read only at start says that it needs a restart.

The same settings are in the terminal as `otium settings` ([reference](reference/settings.md#settings)).
