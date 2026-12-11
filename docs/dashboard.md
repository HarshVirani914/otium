# The dashboard

The review UI at `http://127.0.0.1:6090` (`otium open`). It is local: nothing in it is reachable
from another site.

## Pages

| Page | What it is for |
| --- | --- |
| **Today** | The newest run: one row a job with how far it got, the run's controls and its progress. Open a job for its history and decisions. |
| **Needs you** | Jobs that wait for your decision: an approval, or a step only you can do. |
| **Applications** | Every application, yours and Otium's. Search and filter, open one to change its status, contacts, notes and dates, or export them all. |
| **Profile** | **About you** is what every CV and cover letter is written from. **Answers** holds screening questions and your saved answers. **Documents** holds the PDFs sent with applications. |
| **Settings** | Everything you can change, in five views. |

The foot of the sidebar says what the run is doing. Stop everything with `otium stop` or the menu
bar item (the dashboard cannot stop the services it is served by).

## Needs you

Each job says why it waits.

- **Wants your yes:** the reasons are grouped under the cover letter, the CV and what to know
  before sending. Read or edit the letter, then **Approve** or **Skip**.
- **Needs you:** something only you can do, such as a CAPTCHA or a login. **Open in the agent's
  browser**, do your part, then **Hand back** with an optional note. **Skip** drops the job.

A flagged job keeps its progress, including whether Submit was clicked, so it is never sent twice.

## Settings

| View | What is in it |
| --- | --- |
| **Search** | Titles, places, the German level a posting may ask for and what rules a job out. |
| **Job sources** | What the newest run read and found, every source with its on/off switch, and the job board searches. |
| **Applying** | Jobs a run, what waits for your yes, how documents are written, notifications and the agents on this Mac. |
| **Accounts** | The mailbox, portal accounts, and keys and passwords. Keys are shown only as stored or missing. |
| **Advanced** | The model endpoint, scoring and limits, and every change with who made it. |

A change is checked before it is saved, and a refused change saves nothing. A setting the services
read only at start says that it needs a restart.

The same settings are in the terminal as `otium settings` ([reference](reference/settings.md#settings)).
