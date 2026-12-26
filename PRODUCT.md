# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People looking for a job who want an agent to do the searching, writing and applying. Two audiences with equal weight:

- Someone who uses all of it: Autopilot applies on the days they chose, and they look in once or twice a day.
- Someone who has just installed it, or wants only one part (searching, or a CV for one posting). They need to understand each page, and what an empty one means, without reading the docs.

They use it on their Mac, in the Mac app or a browser (`http://127.0.0.1:6090`).

## Product Purpose

One place to find jobs, get a CV and letter for them, and apply, by hand or by itself. Search, Tailor and Apply each work alone; Autopilot connects them.

Success: the user sees in seconds what was sent (with proof), what needs them, and which new jobs are worth a look.

## Positioning

It applies, not just tracks. Every application comes from facts the user approved, has proof that it arrived, and anything uncertain is handed back instead of guessed. Everything runs on the user's Mac.

## Operating Context

- Otium works whenever it runs. There are no runs, phases or nights.
- A job can need the user (CAPTCHA, login, a question): they answer on the job, or in the agent's browser, and hand it back.
- Notifications open the job in the dashboard.
- Profile, base CVs, answers, settings and applications are in `otium.db` in the user data directory. Browser state, proof and logs are in `runs/`.

## Capabilities and Constraints

- Served by `src/review/server.ts` on 127.0.0.1; same-origin JSON API.
- Stack: React 19, Vite, Tailwind 4, ui-sdk. Read its docs before building a component.
- Never shows a password unless the user asks for one site; never prints secrets.
- Words: those of `CONTEXT.md`.

## Evidence on Hand

Screenshots and tests use the fictional user in `examples/user-data`. No invented companies, counts or success rates in empty states or copy.

## Product Principles

1. Jobs first: the first page is useful to someone who never applies through Otium.
2. Proof over claims: every sent application links to its evidence.
3. Hand back, never guess: uncertainty becomes a clear task for the user.
4. A new user finds their way without docs.
5. A setting stands where it is used, not in one big list.
