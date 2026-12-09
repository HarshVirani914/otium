# One application list

## Why

Applications are kept twice in `otium.db`: the tracker (`applications` table, `otium tracker`) and the
core's ledger (`core_ledger`, the dashboard). The core writes both. A change made with `otium tracker`
reaches the ledger only when the next run sources, so the two can disagree. Code and docs both have
to explain two lists.

## Goals

- The ledger is the only list. A change from any surface shows everywhere at once.
- `otium tracker list | add | set | note | archive | clean` keep their names, flags and output.
- The CV tools still work with no service, agent or model running.
- No row, status, note or folder is lost on upgrade.

Not in scope: folder renames, the docs rewrite, new dashboard features.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **A. The ledger is the only list, same commands** (picked) | Largest change; removes the duplicate and takes nothing away |
| B. Keep both, sync on every tracker command | Small; two lists remain and can drift |
| C. Remove `otium tracker` | Least code; CV-tools-only users lose their by-hand tracker |

## Design

### What the ledger gains

Three fields on a ledger entry: `folder` (the application folder), `verdict` (the fit verdict) and
`archived`. A new migration appends the columns.

### Moving over, once

When the database is first opened after the update:

1. An `applications/tracker.yml` of a much older version is read, as today.
2. The tracker rows are taken into the ledger by the rule used today: the same role is one entry, and
   the row changed last gives its status.
3. `folder`, `verdict` and `archived` are copied to the entry, and its added date becomes the row's
   date when that is earlier.
4. An event records the move, so it never happens twice.

The `applications` table is left as it is, as a backup. Nothing reads or writes it afterwards.

### The commands

`otium tracker` opens the database itself and writes through the ledger's own functions, so every
change has an event, like a change from the dashboard.

| Command | On the ledger |
| --- | --- |
| `list` | Entries that have a status the user would track; archived ones with `--all` |
| `add` | Adds the entry, or updates the one it already is |
| `set`, `note` | Changes that entry; the query matches folder, company or role as today |
| `archive` | Moves the folder to `applications/_archive/` and marks the entry archived |
| `clean` | As `archive`; with `--delete` it deletes the folder for good |

`list` leaves out entries a run only sourced and set aside, which the tracker never held.

### One behaviour that changes

`clean --delete` used to delete the row as well. It now deletes the folder and keeps the entry,
archived. A forgotten entry would let a later run apply to the same job again.

### Removed

- `src/tracker` except what the ledger needs: statuses, channels, matching and the folder moves,
  which move under `src/core`.
- The write-through calls (`recordByHand`, `recordFollowed`, `recordSubmitted`).
- The tracker import before each run's sourcing. The `tracker` preflight check now only reports a
  `tracker.yml` that cannot be read, so its rows are never silently left out.
- `tracker.json` and `tracker.csv` in `export_data`; the ledger export carries the new fields.

The import of the removed pipeline's run history stays.

### Matching

The tracker treated two rows as the same only when company and role were identical. The ledger also
merges near-identical titles at one company. `add` therefore updates an existing entry where the
tracker would have made a second row. It refuses when that entry already has a different folder, so a
near match cannot overwrite another application.

## Your data

Read on 2026-12-07 without writing: 43 tracker rows, all already in the ledger; 38 have a folder,
none is archived. One ledger entry holds two rows, both `Applied`, sharing one folder, so the move
loses nothing.

## Proof it works

- A database with tracker rows is opened once: every row's status, note, folder, verdict and archived
  flag is on a ledger entry, and opening again changes nothing.
- Each `otium tracker` command shows in `list_applications` at once.
- A change in the dashboard shows in `otium tracker list`.
- A job removed with `clean --delete` is not sourced again.

## Left to the builder

Module names under `src/core`, and the order of the pull requests.
