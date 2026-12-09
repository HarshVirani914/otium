# One Application List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The core's ledger is the only list of applications; `otium tracker` reads and writes it.

**Architecture:** The ledger gains `folder`, `verdict` and `archived`. Tracker rows are moved into it once when the database opens. `src/tracker` is deleted; what is still needed moves under `src/core`.

**Tech Stack:** TypeScript strict, Node 26 type stripping, `node:sqlite`, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-one-application-list-design.md`

## Global Constraints

- AGENTS.md conventions: erasable syntax only, `.ts` import paths, file header comments, one-line summary on exports.
- Migrations are appended to `MIGRATIONS` in `src/core/db.ts`, never inserted.
- `otium tracker list | add | set | note | archive | clean` keep their names, flags and output text.
- The old `applications` table is never written or dropped.
- Never open or write `~/Code/Resumes`; never restart the running stack.
- Run only the test files a task names, then `npm test` once at the end.
- One branch, one pull request into `main`: between tasks 2 and 3 the commands are not yet consistent.

## Review Focus

1. `add` with a title close to another role's at the same company, with a different folder: refused naming the existing entry, folder not overwritten.
2. An unreadable `tracker.yml`: the service still opens, preflight and `otium tracker` name the file, the file stays.
3. Two processes opening an unmoved database at once: each row moved once.
4. A tracker row with an empty company or role: left in the old table, the move does not fail.
5. `archive` when `applications/_archive/<name>` exists: error, entry not marked archived.

---

### Task 1: The ledger keeps folder, verdict and archived

**Files:**
- Create: `src/core/statuses.ts` (moved from `src/tracker/entry.ts`: `TRACKER_STATUSES`, `TrackerStatus`, `CLOSED_STATUSES`, `CHANNELS`, `Channel`, `isStatus`, `isChannel`, `keyOf`)
- Modify: `src/core/db.ts` (append migration), `src/core/ledger.ts`, `src/core/export.ts`
- Test: `test/core-export.test.ts`, `test/core-ledger.test.ts`

**Interfaces:**
- Produces: `LedgerJob` gains `folder: string`, `verdict: string`, `archived: boolean`.
- Produces: `keepFiles(c: Change, id: string, files: { folder?: string; verdict?: string; archived?: boolean }): void` in `ledger.ts`, with events `job_folder_changed`, `job_verdict_changed`, `job_archived`.

- [ ] **Step 1: Failing test** in `test/core-ledger.test.ts`: after `add_application`, `list_ledger` returns `folder: ""`, `verdict: ""`, `archived: false`. In `test/core-export.test.ts`, the `ledger.csv` header contains `folder,verdict,archived`.
- [ ] **Step 2:** `node --test test/core-ledger.test.ts test/core-export.test.ts`, expect FAIL on the missing fields.
- [ ] **Step 3:** Migration: `folder TEXT NOT NULL DEFAULT ''`, `verdict TEXT NOT NULL DEFAULT ''`, `archived INTEGER NOT NULL DEFAULT 0` on `core_ledger`. Extend `jobShape`, `Row`, `toJob`, export columns; add `keepFiles`.
- [ ] **Step 4:** Same command, expect PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5:** Commit `feat: the ledger keeps an application's folder, verdict and archived mark`.

### Task 2: Move the tracker into the ledger, once

**Files:**
- Create: `src/core/tracker-move.ts`
- Modify: `src/core/db.ts` (`openCoreDatabase`), `src/core/sourcing.ts` (stop reading the tracker), `src/core/old-stores.ts` (run history only), `src/core/commands.ts` (`import_ledger`; drop every `before`/`ready` that calls `withTracker`), `src/core/task-commands.ts`, `src/core/preflight/tracker.ts`
- Test: `test/core-ledger.test.ts`, `test/core-preflight.test.ts`, `test/core-sourcing.test.ts`

**Interfaces:**
- Produces: `moveTracker(db: DatabaseSync, dataDir: string): void`, called inside `openCoreDatabase`'s transaction; never throws for a bad `tracker.yml`.
- Produces: `readTrackerYml(dataDir: string): TrackerRow[]`, throws `Refusal` naming the file.
- Consumes: `importOldStores`, `keepFiles` (Task 1).

- [ ] **Step 1: Failing tests.** Seed the `applications` table with SQL (say in a comment that no tool creates it any more), then open the core:
  - each row's status, notes, folder, verdict and archived flag is on one ledger entry, and `addedAt` starts with the row's `date_added`;
  - opening again leaves `list_ledger` events unchanged;
  - an entry the ledger already holds takes the row's status (the tracker is the user's own word);
  - two rows for one role give one entry, with the folder and status of the row changed last;
  - a row with an empty role is skipped and opening succeeds;
  - an `applications/tracker.yml` is moved and renamed `tracker.yml.imported`; a broken one stays, the core opens, and preflight check `tracker` fails naming it;
  - a role in the moved rows is not sourced again.
- [ ] **Step 2:** `node --test test/core-ledger.test.ts test/core-preflight.test.ts test/core-sourcing.test.ts`, expect FAIL.
- [ ] **Step 3:** Implement. The table move is guarded by event kind `tracker_moved` (subject `source`/`tracker`); `tracker.yml` is taken whenever the file is there. The preflight check runs `readTrackerYml`.
- [ ] **Step 4:** Same command, expect PASS.
- [ ] **Step 5:** Commit `feat: tracker rows move into the ledger once`.

### Task 3: `otium tracker` works on the ledger

**Files:**
- Create: `src/core/by-hand.ts`, `src/core/application-folders.ts` (moved from `src/tracker/folders.ts`)
- Modify: `src/cv/main.ts`, `src/cli/init/data.ts` (`openCoreDatabase(dir).close()` in place of `Tracker.use`)
- Test: `test/cv-tracker.test.ts`, `test/cli.test.ts`, `test/cli-cv.test.ts`

**Interfaces:**
- Consumes: `openCoreDatabase`, `transaction`, `keepFiles`, `setStatus`, `findInLedger`, `readTrackerYml`.
- Produces, all in `by-hand.ts`, each opening the database itself with `who: "cli"`:
  - `tracked(db, options: { all?: boolean }): LedgerJob[]` — entries with a folder, a `tracker` or `manual` origin, or an application status; archived only with `all`.
  - `put(c, { company, role, url?, folder?, status?, verdict?, channel? }): LedgerJob`
  - `one(db, query): LedgerJob` — folder name or path first, then part of "company role"; same error texts as today.
  - `archive(c, jobs): { moved: string[]; errors: FolderFailure[] }` and `remove(c, jobs): { removed: string[]; errors: FolderFailure[] }`

- [ ] **Step 1: Rewrite `test/cv-tracker.test.ts`** to read rows through `tracked`. Keep every current behaviour test, except:
  - the status-date test goes (the event log holds the dates);
  - `clean --delete --yes` deletes the folder, and the entry stays with `archived: true` and `folder: ""`.
  Add: `set` shows in `list_applications` at once; `update_application` shows in `tracker list`; a near title with another folder is refused naming the entry; a broken `tracker.yml` makes every command fail naming it; an existing archive folder leaves the entry unarchived.
- [ ] **Step 2:** `node --test test/cv-tracker.test.ts`, expect FAIL.
- [ ] **Step 3:** Implement, then point `tracker()` in `src/cv/main.ts` at it. `put` updates the matched entry, and throws when that entry has a different non-empty folder.
- [ ] **Step 4:** `node --test test/cv-tracker.test.ts test/cli.test.ts test/cli-cv.test.ts`, expect PASS.
- [ ] **Step 5:** Commit `feat: otium tracker reads and writes the ledger`.

### Task 4: Remove the second list

**Files:**
- Delete: `src/tracker/`
- Modify: `src/core/ledger.ts` (drop `recordByHand`, `recordFollowed`; `sameCompany` moves here), `src/core/stages.ts`, `src/core/replies.ts` (`trackSent` writes the ledger), `src/core/export.ts` (two tables), `cv-skills/otium-tracker/SKILL.md`, `docs/reference.md`, `CONTEXT.md`, `CHANGELOG.md`, `examples/user-data/README.md`
- Test: `test/core-tracker.test.ts`, `test/core-jobs.test.ts`, `test/core-applying.test.ts`, `test/core-proof.test.ts`, `test/core-export.test.ts`

**Interfaces:**
- Consumes: `tracked`, `keepFiles`.

- [ ] **Step 1: Change the tests** to assert on `list_ledger` / `list_applications`: a sent application has `folder: "applications/<name>"`, the verdict, `channel: "autopilot"` and, when notes were empty, `Submitted by autopilot; proof: …`; notes the user wrote are kept. `export_data` writes `ledger` and `events` only.
- [ ] **Step 2:** `node --test test/core-tracker.test.ts test/core-jobs.test.ts test/core-applying.test.ts test/core-proof.test.ts test/core-export.test.ts`, expect FAIL.
- [ ] **Step 3:** Implement, delete `src/tracker/`, update the text files. CHANGELOG under `[Unreleased]`, naming the `clean --delete` change.
- [ ] **Step 4:** `npx tsc --noEmit`; `npm test`. Expected: all pass, except the menu bar test when this Mac is in silent mode. `grep -rn "tracker/tracker" src test` prints nothing.
- [ ] **Step 5:** Commit `refactor: remove the old tracker`, push, open the pull request.
