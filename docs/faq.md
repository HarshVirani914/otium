# FAQ

## Is it safe to let an agent apply for me?

It is built so the agent cannot do much on its own. Every CV line comes from a base CV you approved, and every claim is checked against your facts;
an application that fails a check waits for you and is not sent; it never
solves a CAPTCHA, never logs in to a job board for you and never writes a diversity answer. The
agent has no shell, file or web tool, reaches Chrome only through a redacting proxy and holds none of
your secrets. Still, let Autopilot **practise** first and read what it writes. See [SECURITY.md](../SECURITY.md).

## Does it break job boards' terms of service?

Automated applying can. LinkedIn, XING, StepStone and Indeed limit automation. The pipeline keeps
low volume (daily caps, random gaps, a window, stops on any warning) and uses your own logged-in
browser, but you are responsible for how you use it and for the accounts you put at risk.

## What does it cost?

The software is free (MIT). Applying uses an agent: Hermes on a model endpoint you choose (a local
model costs nothing but electricity), or your own Claude, OpenAI or Google subscription with the other agents. A
full [acceptance run](acceptance.md) takes about an hour of model calls; nothing prompts you to run it.

## Which agent and model should I use?

Hermes Agent on a hosted model is the only combination that has passed the full acceptance run
([verified list](verified.md)). Claude Code and Codex are supported with a model and effort of your choice; Antigravity CLI
and OpenCode are attended. A combination that is not verified works as far as anyone knows: the
doctor says so in one line, and nothing is blocked.

## Can I use a local model?

Yes, any OpenAI-compatible endpoint, if it runs with a **64k context or more**.
See [local models](setup/local-models.md).

## Does it work on Linux or Windows?

Not yet. The launcher uses launchd, the Keychain and `caffeinate`. The agent installer detects
Linux and Windows layouts, but Otium itself is macOS only.

## Where is my data?

In your **user data directory** (`AUTOPILOT_DATA`, default `user/`, git-ignored): profile, base CVs,
answers, applications and tracker. Proof and logs are in `runs/`; secrets in the macOS Keychain.
Nothing is sent anywhere except to the job boards, the model endpoint and your mailbox.

## What does it do with my CV?

The CV for a job is arranged from a base CV you approved, whose lines are never rewritten, with a headline and
summary for the posting. The letter is written new. Code and a second model check both against your facts, and
the ATS check reads the PDF back.

## How does it decide which jobs to apply to?

It filters by the hard rules in your profile (where and when you can work, job type, languages), removes jobs already in
your tracker, scores the rest and takes the best, up to your daily number. A fit check against your facts then decides whether a job is
applied to by itself or skipped; a job whose checks fail waits in Needs you.

## What if it crashes or my Mac sleeps?

The pipeline keeps the state: each job goes on from where it stopped and is never sent twice. The Mac is kept awake
while applications are worked on (on power), but closing the lid still sleeps it.

## Can it run in the day, or all the time?

Yes. It works whenever its services run, sends on the days you choose, and a schedule can start it.

## How do I stop it?

Switch it off on the **Autopilot** page (or `otium set_autopilot --on false`), or `otium stop` for every service.

## How do I add a company or a job board?

Add a source under Jobs, Edit searches, Where Otium looks for a system it already reads (see the
[reference](reference/pipeline.md#discovery)). A new system needs an adapter: see [CONTRIBUTING.md](../CONTRIBUTING.md).
