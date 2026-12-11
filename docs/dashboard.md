# The dashboard

The review UI at `http://127.0.0.1:6090` (`otium open`). It is local: nothing in it is reachable
from another site. The screenshots show fictional data.

## Pages

| Section | Page | What it is for |
| --- | --- | --- |
| Run | **Live run** | The newest run as a graph of sources and stages, or as columns of jobs, with the run's controls. Open a stage for its jobs, and a job for its path, history and decisions. |
| Run | **Needs you** | Jobs that wait for your decision: an approval, or a step only you can do. |
| Run | **Agents** | The agents on this Mac, whether Otium's plugin is installed in each, whether it connects and when it last worked. |
| Jobs | **Sources** | What the newest run read, found and failed on, and every source with its on/off switch. |
| Jobs | **Applications** | Every application, yours and Otium's. Search and filter, change a status in the row, open one for contacts, notes and dates, or export them all. |
| Profile and documents | **Profile and stories** | The facts every application is written from: your profile and your stories. |
| Profile and documents | **Move story cards** | Each old story card beside the structured story proposed from it, for you to approve or reject. |
| Profile and documents | **Answers** | Screening questions without an answer, and the answers you saved. |
| Profile and documents | **New library text** | Sentences an agent wrote for one application that wait for you. |
| Profile and documents | **Documents** | The PDFs sent with applications, the names the employer sees and their order in the merged PDF. |
| Settings | **Settings** | Everything you can change, in sections. |

The foot of the sidebar says what the run is doing. Stop everything with `otium stop` or the menu
bar item (the dashboard cannot stop the services it is served by).

## Live run

![Live run: a graph of the pipeline's stages with the number of jobs in each](images/dashboard-tonight.png)

## Needs you

![Needs you: one job asking for approval with its reasons, and one stopped at a CAPTCHA](images/dashboard-needs-you.png)

Each job says why it waits.

- **Asks for approval:** the reasons are grouped under the cover letter, the CV and what to know
  before sending. Read or edit the letter, then **Approve** or **Skip**.
- **Needs you:** something only you can do, such as a CAPTCHA or a login. **Open in the agent's
  browser**, do your part, then **Hand back** with an optional note. **Skip** drops the job.

A flagged job keeps its progress, including whether Submit was clicked, so it is never sent twice.

## Applications

![Applications: a table of every application with its status](images/dashboard-pipeline.png)

## Settings

![Settings: job boards](images/dashboard-model.png)

The sections are What to look for, Job boards, Scoring, Gate, A run, Notifications, Model,
Tailoring, Mailbox, Portal accounts, Keys and passwords, and Changes. A change is checked before it
is saved, and a refused change saves nothing. A setting the services read only at start says that it
needs a restart. **Changes** lists every change with who made it. Keys and passwords are shown only
as stored or missing.

The same settings are in the terminal as `otium settings` ([reference](reference/settings.md#settings)).

## On a phone

The layout fits a narrow screen.

<p><img src="images/dashboard-tonight-mobile.png" alt="Live run on a narrow screen, as columns" width="300"></p>
