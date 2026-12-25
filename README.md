<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/otium/otium-horizontal-on-dark.svg">
    <img alt="Otium" src="docs/brand/otium/otium-horizontal-on-light.svg" width="320">
  </picture>
</p>

<p align="center">
  <b>Otium applies to jobs for you, from your own Mac, using only facts you approved.</b><br>
  It finds relevant jobs, writes a CV and cover letter for each, fills in the applications,
  and hands back anything it is unsure about.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green"></a>
  <img alt="Node 26 or newer" src="https://img.shields.io/badge/node-%E2%89%A526-339933">
  <img alt="Platform: macOS" src="https://img.shields.io/badge/platform-macOS-lightgrey">
  <img alt="M8ven Score" src="https://m8ven.ai/badge/mcp/harshvirani914/otium">
</p>

<p align="center">
  <img src="docs/images/demo.gif" alt="A 15-second tour: Otium finds jobs, writes the CV and letter, applies, asks you when unsure, and tracks every application" width="760"><br>
  <sub><a href="docs/media/demo.mp4">Watch the tour as a video</a></sub>
</p>

```bash
npm create otium
```

<p align="center">
  Needs macOS, Node 26+, git, Google Chrome and an AI agent such as Claude Code or Hermes.<br>
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#safety">Safety</a> ·
  <a href="docs/index.md">Documentation</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

## Quick start

**1. Set up.** `npm create otium` clones Otium into `./otium` and starts a guided setup. It installs
missing tools, helps you write down your facts, asks what jobs you want, and connects your agent
and mailbox. Secrets go to the macOS Keychain.

**2. Try it without sending anything.**

```bash
otium login        # sign in to the job boards once (you type the passwords)
otium start        # start Otium: it finds jobs by itself
otium set_autopilot --on true --practice true   # everything except Submit
otium open         # the dashboard
otium app install  # or the same as a Mac app, with an icon in the menu bar
```

The dashboard shows the jobs it picked, the CV and letter for each, and what needs you.

**3. Go live** when the drafts look right.

```bash
otium set_autopilot --on true --practice false
otium set_schedule --days '["mon","tue","wed","thu","fri"]' --time 08:30   # optional: have the Mac start Otium
```

New here? Follow [your first practice](docs/first-run.md).

## Why Otium

- **It does not make things up.** CVs and letters come from facts you approved. Checks hold back a
  claim they cannot trace to one.
- **It applies, not just tracks.** One job at a time in a real Chrome, with proof of each submission
  kept, and never the same application twice.
- **It asks when unsure.** A CAPTCHA, a login wall or a question your facts do not answer goes to a
  **Needs you** list, and you finish that step.
- **It runs on your machine.** Your files stay in a folder you own, and the services listen only on
  `127.0.0.1`. The AI model you choose does see your facts and the job postings it works on.
- **You choose the agent.** Hermes Agent (default), Claude Code, Codex, Antigravity CLI or OpenCode.

<p align="center">
  <img src="docs/images/dashboard-jobs.jpg" alt="The Jobs page: the sky of the hour with what Autopilot sent today, the job list, and the open job beside it" width="860"><br>
  <sub>The Jobs page, shown with fictional data.</sub>
</p>

## How it works

```text
find postings ──► filter and score ──► write CV + letter ──► check ──► apply ──► your review
```

| Step | What happens |
| --- | --- |
| **Find** | Reads company job boards (Greenhouse, Lever, Ashby, Workday, Personio and more), the German Bundesagentur für Arbeit and, in your own logged-in browser, LinkedIn, XING, StepStone and Indeed. |
| **Pick** | Filters, removes duplicates, scores, and takes the best, up to your daily number (15 by default). |
| **Write** | Writes a CV and cover letter per job from a base CV you approved and your profile, and checks every claim against them ([how](docs/reference/pipeline.md#tailoring-from-a-base-cv)). |
| **Check** | Anything that fails a check waits for you in Needs you and is never sent as it is. |
| **Apply** | Fills the form, uploads the documents and keeps the confirmation as proof. |

More in the [architecture overview](docs/architecture.md) and the [reference](docs/reference.md).

## Safety

- It **never solves a CAPTCHA** and **never types your job-board password**; both are yours to do.
- It **never writes a diversity or demographic answer** for you.
- The agent runs **contained**: no terminal, file, code or web tool, and a browser only through a
  proxy that hides your secrets.
- Per-board daily caps and random gaps limit the volume.

Applying automatically can breach a job board's terms of service; you are responsible for how you
use it. See [SECURITY.md](SECURITY.md) for the trust model and how to report a vulnerability.

## Status

Pre-1.0, used by its author in Germany, macOS only. [Verified](docs/verified.md) with a full
acceptance run: Hermes Agent and Claude Code. Codex, Antigravity CLI and OpenCode are supported but
not yet verified. Watch your first applications closely.

## Requirements

- macOS, Node.js 26 or newer, and git
- Google Chrome (setup offers to install the other tools it needs)
- An agent: [Hermes Agent](https://github.com/NousResearch/hermes-agent) with any OpenAI-compatible
  model, or [your own agent](docs/setup/own-agent.md) with its subscription
- Optional: a mailbox for portal accounts ([mail setup](docs/setup/mail.md))

## Documentation

| I want to | Read |
| --- | --- |
| Try it for the first time | [Your first practice](docs/first-run.md) |
| Use another agent or a local model | [Your own agent](docs/setup/own-agent.md), [local models](docs/setup/local-models.md) |
| Fix a problem | [Troubleshooting](docs/troubleshooting.md), [FAQ](docs/faq.md) |
| Understand it | [Architecture](docs/architecture.md), [reference](docs/reference.md) |
| See everything | [Documentation index](docs/index.md) |

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Credits

<details>
<summary>Libraries, ported code and data, with their licences</summary>

- The review UI (`web/`) is built with [shadcn/ui](https://github.com/shadcn-ui/ui)
  (MIT License, Copyright (c) 2023 shadcn; its component sources were added to
  `web/src/components/ui/` with the `shadcn` CLI and its `base-nova` style),
  [Base UI](https://github.com/mui/base-ui) (MIT License),
  [React and React DOM](https://github.com/facebook/react) (MIT License, Copyright (c)
  Meta Platforms, Inc. and affiliates), [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss)
  and `@tailwindcss/vite` (MIT License, Copyright (c) Tailwind Labs, Inc.),
  [tw-animate-css](https://github.com/Wombosvideo/tw-animate-css) (MIT License),
  the graph's node and line pieces in `web/src/components/flow/`, adapted from
  [React Flow UI](https://reactflow.dev/ui) (MIT License, Copyright (c) webkid GmbH),
  with [React Flow](https://github.com/xyflow/xyflow) (MIT License) drawing the graph, the
  timeline in `web/src/components/reui/` from [ReUI](https://github.com/keenthemes/reui)
  (MIT License, Copyright (c) 2025 Keenthemes Inc),
  [class-variance-authority](https://github.com/joe-bell/cva) (Apache License 2.0),
  [cn](https://www.npmjs.com/package/cn) (MIT License),
  [Lucide](https://github.com/lucide-icons/lucide) icons (ISC License), the agent logos
  from [@lobehub/icons-static-svg](https://github.com/lobehub/lobe-icons) (MIT License; the
  marks belong to their owners and only name the agent), the
  [Geist](https://github.com/vercel/geist-font) font through Fontsource (SIL Open Font
  License 1.1), and built with [Vite](https://github.com/vitejs/vite) and
  `@vitejs/plugin-react` (MIT License) and TypeScript (Apache License 2.0). All are
  dependencies of `web/` only; the font is bundled, so the page loads nothing from
  elsewhere.

- `otium init` asks its questions with [Clack](https://github.com/bombshell-dev/clack)
  (`@clack/prompts`, MIT License, Copyright (c) 2025-Present Bombshell contributors); used as a dependency, no code
  copied. Its flow (one prompter seam, keep-or-change on a second run, a doctor with a fix
  per problem) follows the onboarding wizard of [OpenClaw](https://github.com/openclaw/openclaw)
  (MIT License); no code copied.

- The IMAP mailbox is read with [imapflow](https://github.com/postalsys/imapflow) (MIT
  License, Copyright (c) Postal Systems OÜ); used as a dependency, no code copied.

- The vault is encrypted with [age-encryption](https://github.com/FiloSottile/typage)
  (typage), BSD 3-Clause License, Copyright 2023 The age Authors; used as a dependency,
  no code copied.

- The runbook format in `runbooks/` (success detection, upload order, Submit-button and
  CAPTCHA notes per application system) is modelled on the site notes the AIHawk
  project published; no code or text was copied.

- The Greenhouse, Lever, Ashby, SmartRecruiters and Workday CXS adapters
  (`src/discovery/greenhouse.ts`, `lever.ts`, `ashby.ts`, `smartrecruiters.ts`,
  `workday.ts`) are ported from the scrapers of the same names in
  [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers)
  (`src/ats_scrapers/scrapers/`), and the 403/429 backoff with `Retry-After` in
  `src/discovery/limiter.ts` follows its `fetch.py`. MIT License, Copyright (c) 2026
  Kalil Bouzigues.
- The Personio, Recruitee, Join, Workable, softgarden and d.vinci adapters are written
  new. Their endpoints were checked against the scrapers of
  [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers) (MIT License,
  Copyright (c) 2026 Kalil Bouzigues), and the Join adapter (`src/discovery/join.ts`)
  follows the request pattern of its `join_com.py`: the company id from the company
  page, then the `publicJobs` GraphQL query.
- The Anlagen PDF is merged with [pdf-lib](https://github.com/Hopding/pdf-lib) (a
  dependency, no code copied), MIT License, Copyright (c) 2019 Andrew Dillon.
- The Bundesagentur client (`src/discovery/bundesagentur.ts`) is written new from the
  OpenAPI description in [bundesAPI/jobsuche-api](https://github.com/bundesAPI/jobsuche-api)
  (no licence stated; its description was read, no code was copied).
- The Germany location signals in `search.yml` (`locations.inside`, imported into the settings) come from
  [ashishtiwari03/work-in-germany](https://github.com/ashishtiwari03/work-in-germany)
  (`config.yml`), MIT License, Copyright (c) 2026 Ashish Tiwari.
- The place list and country codes in `data/geonames/` are built by
  `scripts/build-places.ts` from [GeoNames](https://www.geonames.org) `cities500.txt`
  and `countryInfo.txt`, licensed under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). `data/geonames/README.md`
  records the download.
- The titles, exclusions and Greenhouse boards in `search.yml` were seeded from the
  `portals.yml` of [career-ops](https://github.com/santifer/career-ops), MIT License,
  Copyright (c) 2026 Santiago Fernández de Valderrama.
- The registry seed lists in `registry/seeds/` are copies of the `ats-companies` CSVs
  of [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers) (MIT License,
  Copyright (c) 2026 Kalil Bouzigues; its lists draw on
  [latmay/ats-career-page-urls](https://huggingface.co/datasets/latmay/ats-career-page-urls),
  CC BY 4.0) and the `config.yml` of
  [ashishtiwari03/work-in-germany](https://github.com/ashishtiwari03/work-in-germany)
  (MIT License, Copyright (c) 2026 Ashish Tiwari). `registry/seeds/README.md` records
  the commits and provenance.
- Further Greenhouse boards in `search.yml` were found by scanning the board lists of
  [ashishtiwari03/work-in-germany](https://github.com/ashishtiwari03/work-in-germany)
  (`config.yml`) and [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers)
  (`ats-companies/greenhouse.csv`), both MIT License.
- The CV commands in `src/cv/` (fit check, build, ATS check
  and tracker) and their templates and styles are ported to TypeScript
  from the `cv/` scripts of the author's private Resumes repository, by the same author,
  under this repository's MIT License. The CV and letter styles embed the
  [Figtree](https://github.com/erikdkennedy/figtree) and
  [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) fonts (SIL Open Font
  License 1.1). PDFs are printed with [Playwright](https://github.com/microsoft/playwright)
  (Apache License 2.0) and templates rendered with
  [Nunjucks](https://github.com/mozilla/nunjucks) (BSD 2-Clause License).

</details>

## License

MIT, see [LICENSE](LICENSE).
