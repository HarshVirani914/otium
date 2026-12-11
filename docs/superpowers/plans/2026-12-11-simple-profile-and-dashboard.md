# Simple profile and dashboard Implementation Plan

> **For agentic workers:** use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** One plain profile replaces stories and facts, and the dashboard is rebuilt on its own UI kit over ui-sdk.

**Architecture:** The existing profile file already holds a portal-style profile; it gains free text
per experience, a `projects` list and `never_claim`. The writer is fed from those through one
adapter, so writer, CV writer and review stay as they are until the old store is deleted.

**Tech Stack:** Node 26 type stripping, zod, `node --test`, React 19, Tailwind 4, `@ui-sdk/react` 0.1.0-beta.25.

**Spec:** `docs/superpowers/specs/2026-12-11-simple-profile-and-dashboard-design.md`

## Global Constraints

- Erasable TypeScript only; local imports end in `.ts`; each file starts with a 2 to 5 line header.
- Tests use the fictional user in `examples/user-data`; run only the test files a change touches.
- Applications go out without the user approving each one.
- Old user files are never changed or deleted by the conversion.
- UI: rows 40px, controls 32px, radius 6px and 10px, Geist 13/14/16/20px, weights 400 and 500; colour means status only.

## Review Focus

- A story whose id matches no experience becomes a project, never dropped.
- A qualifier ("in testing") survives conversion into the text.
- Running the conversion twice changes nothing the second time.
- A profile with no projects and no `never_claim` still writes a letter.
- A number only in a "What did you do?" box is accepted by the number check.

---

### Task 1: Profile text and conversion

**Files:** Create `src/profile/convert.ts`, test `test/profile-convert.test.ts`.

**Produces:** `convertProfile(profileYaml: string, stories: Story[]): string` returns the profile YAML with
`experience[].what`, `projects: {id,title,dates,skills,what}[]` and `never_claim: string[]`.
An entry that already has `what` is left alone.

- [ ] Failing tests: story matched by `experience[].story` fills `what`; unmatched story becomes a project; qualifiers appear in `what`; absences land in `never_claim`; second run returns the same text.
- [ ] Implement, `node --test test/profile-convert.test.ts` passes, commit.

### Task 2: The writer reads the profile

**Files:** Create `src/profile/evidence.ts`; modify `src/core/work/tailor.ts`, `src/tailoring/checks.ts`; tests `test/core-writer.test.ts`, `test/letter-checks.test.ts`.

**Consumes:** the profile shape of Task 1.
**Produces:** `evidenceFromProfile(profileYaml: string): { version: number; story: Story }[]`, one story per
experience or project with `what`, one fact per sentence, `never_claim` as absences.

- [ ] Failing test: a run with a converted profile and an empty story store writes a letter.
- [ ] `tailor.ts` uses it when any entry has `what`; `qualifiers` and `claims` checks removed.
- [ ] Tests pass, commit.

### Task 3: Convert from the command line and the dashboard

**Files:** Modify `src/core/facts.ts`, `src/core/commands.ts`; test `test/profile-convert-command.test.ts`.

**Produces:** command `convert_profile` (user only) that saves a new profile version from `convertProfile`.

- [ ] Failing test through the harness, implement, pass, commit.

### Task 4: CV without the sentence library

**Files:** Modify `src/cv/select.ts`, `src/cv/data.ts`, `src/tailoring/cv-written.ts`; test `test/cv-written.test.ts`.

**Produces:** in writer mode the CV's sections come from profile experience and projects; no `library/` needed.

- [ ] Failing test: build with `library/` removed. Implement, pass, commit. Open pull request "profile".

### Task 5: UI kit

**Files:** Create `web/src/ui/{button,field,token-input,file-drop,row-list,status,drawer,dialog,tabs,toast,command-menu,page,empty,progress,timeline}.tsx`, `web/src/ui/theme.css`; modify `web/src/index.css` (`@import "@ui-sdk/core/layer.css";` first).

- [ ] Each wraps the ui-sdk component of the same job; `npm run build` in `web/` passes; commit.

### Task 6: Profile page

**Files:** Create `web/src/pages/profile.tsx`; modify `web/src/routes.ts`, `web/src/App.tsx`; delete `pages/facts.tsx`, `pages/story-moves.tsx`, `core/library-text-page.tsx`, `core/story*.tsx`.

**Produces:** commands `get_profile`, `save_profile` with the profile as fields.

- [ ] Sections About you, Experience, Projects, Education, Skills, Languages, Job preferences, Never claim; Answers and Documents as tabs. Verify in the browser; commit.

### Task 7: CV upload fills the profile

**Files:** Create `src/profile/import-cv.ts`, `src/profile/import-cv-prompt.md`; test with `test/fake-writer.ts`.

**Produces:** `importCv(text: string, ask): Promise<ProfileFields>`; the page shows the result to correct before saving.

- [ ] Failing test, implement, wire FileDrop, pass, commit. Open pull request "profile page".

### Task 8: Today, Needs you, Applications, Settings

**Files:** Create `web/src/pages/today.tsx`; rebuild `core/needs-you.tsx`, `pages/applications.tsx`, `pages/settings.tsx`; delete `pages/workflow.tsx`, `components/flow/`, `components/ui/`; drop `@base-ui/react`, `shadcn`, `@xyflow/react`.

- [ ] One page per commit, each checked in the browser at desktop and 375px. Update `docs/dashboard.md` and screenshots. Open pull request "dashboard".
