# Credits

The libraries, ported code and data Otium builds on, with their licences. Code brought in from
another project is added here.

- The dashboard (`web/`) is built with ui-sdk (`@ui-sdk/core` and `@ui-sdk/react`), [shadcn/ui](https://github.com/shadcn-ui/ui)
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
  [Figtree](https://github.com/erikdkennedy/figtree), Gabarito and
  [Geist Mono](https://github.com/vercel/geist-font) fonts through Fontsource (SIL Open Font
  License 1.1), and built with [Vite](https://github.com/vitejs/vite) and
  `@vitejs/plugin-react` (MIT License) and TypeScript (Apache License 2.0). All are
  dependencies of `web/` only; the fonts are bundled, so the page loads nothing from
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

- The Mac app (`app/`) runs on [Electron](https://github.com/electron/electron) (MIT License) and is
  packed with `@electron/packager` (BSD 2-Clause License); both are dependencies, no code copied.
