# Limits and retention

## Caps

Each portal has a budget over the last 24 hours. It is the same at any hour, and midnight does not reset
it.

| Portal | Job pages | Search pages | Applications |
| --- | --- | --- | --- |
| LinkedIn | 40 | 16 | 5 |
| XING | no cap | no cap | 5 |
| StepStone | no cap | no cap | 10 |
| Indeed | no cap | no cap | 10 |

Autopilot sends up to 15 applications a day over all sources, from Monday to Friday. Both are on the
**Autopilot** page.

## Pauses

Between two actions on a portal Otium waits a random 20 to 60 seconds. The browser refuses a portal page
that was not counted first, so an agent that forgets cannot go around the caps.

A warning, a security check or a login page stops that portal for 24 hours. Sign in again with
`otium login` if it was a login page.

## Retention

| What | Deleted |
| --- | --- |
| Pictures of each step and the copies made for uploading | when the job has ended |
| Logs of the agent | after 15 days |
| Documents written for a job that was then skipped or closed | after 15 days |
| CV and letter you sent, the confirmation page and its picture | never |

You can delete the rest yourself: your data is in one folder, and `runs/` holds the logs and proof.
