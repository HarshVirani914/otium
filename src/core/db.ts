// The core's tables in the user data directory's otium.db: opening it and bringing it to the
// newest numbered migration. Owns the schema only. The database is shared with the settings
// and the tracker, so the core's tables carry a prefix and it counts its own migrations.

import { retireStories } from "./old-stories.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { migrateProfile } from "../profile/migrate.ts";
import { migrateModes } from "../profile/migrate-modes.ts";
import { migrateQueries } from "../profile/migrate-queries.ts";
import { migrateSearches } from "../profile/migrate-searches.ts";
import { errorMessage } from "../util/error.ts";
import { carryOldRules } from "./document-settings.ts";
import { moveTracker } from "./tracker-move.ts";

/** Applied in order, each once; a released one is never edited, a change is a new one. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE core_runs (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    status TEXT NOT NULL CHECK (status IN ('running', 'stopped', 'closed')),
    dry_run INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX core_runs_one_open ON core_runs (status <> 'closed') WHERE status <> 'closed';
  CREATE TRIGGER core_runs_closed BEFORE UPDATE ON core_runs WHEN OLD.status = 'closed'
    BEGIN SELECT RAISE(ABORT, 'a closed run is never reopened'); END;

  CREATE TABLE core_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_kind TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    who TEXT NOT NULL,
    reason TEXT NOT NULL,
    change TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX core_events_subject ON core_events (subject_kind, subject_id);
  CREATE TRIGGER core_events_no_edit BEFORE UPDATE ON core_events
    BEGIN SELECT RAISE(ABORT, 'an event is never edited'); END;
  CREATE TRIGGER core_events_no_delete BEFORE DELETE ON core_events
    BEGIN SELECT RAISE(ABORT, 'an event is never deleted'); END;
  `,
  `
  CREATE TABLE core_ledger (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    url TEXT NOT NULL,
    status TEXT NOT NULL,
    added_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE core_ledger_names (
    source TEXT NOT NULL,
    ref TEXT NOT NULL,
    number INTEGER NOT NULL REFERENCES core_ledger(number),
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    url TEXT NOT NULL,
    PRIMARY KEY (source, ref)
  );
  CREATE TABLE core_imports (
    source TEXT PRIMARY KEY,
    read INTEGER NOT NULL,
    stored INTEGER NOT NULL,
    replaced_at TEXT
  );
  `,
  `
  CREATE TABLE core_jobs (
    number INTEGER PRIMARY KEY REFERENCES core_ledger(number),
    state TEXT NOT NULL,
    stopped_at TEXT,
    why TEXT,
    cause TEXT
  );
  CREATE TABLE core_job_passes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number INTEGER NOT NULL REFERENCES core_jobs(number),
    stage TEXT NOT NULL,
    took_in TEXT NOT NULL,
    produced TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX core_job_passes_job ON core_job_passes (number);
  `,
  `
  ALTER TABLE core_runs ADD COLUMN left_out TEXT NOT NULL DEFAULT '[]';
  `,
  `
  CREATE TABLE core_sourcing (
    run INTEGER PRIMARY KEY REFERENCES core_runs(number),
    state TEXT NOT NULL,
    sources INTEGER NOT NULL,
    collection TEXT,
    error TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE TABLE core_sources_read (
    run INTEGER NOT NULL REFERENCES core_runs(number),
    key TEXT NOT NULL,
    system TEXT NOT NULL,
    board TEXT NOT NULL,
    error TEXT,
    PRIMARY KEY (run, key)
  );
  CREATE TABLE core_postings (
    run INTEGER NOT NULL REFERENCES core_runs(number),
    id TEXT NOT NULL,
    merge_key TEXT NOT NULL,
    outcome TEXT NOT NULL,
    reason TEXT,
    score REAL,
    job INTEGER REFERENCES core_ledger(number),
    posting TEXT NOT NULL,
    breakdown TEXT,
    PRIMARY KEY (run, id)
  );
  CREATE INDEX core_postings_merge ON core_postings (run, merge_key);
  CREATE INDEX core_postings_id ON core_postings (id);
  `,
  `
  CREATE TABLE core_tasks (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    run INTEGER NOT NULL REFERENCES core_runs(number),
    job INTEGER NOT NULL REFERENCES core_jobs(number),
    kind TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('queued', 'held', 'done', 'failed', 'expired', 'cancelled')),
    holder TEXT,
    expires_at TEXT
  );
  CREATE UNIQUE INDEX core_tasks_one_per_job ON core_tasks (job) WHERE state IN ('queued', 'held');
  CREATE UNIQUE INDEX core_tasks_one_per_holder ON core_tasks (holder) WHERE state = 'held';
  CREATE TABLE core_applications (
    run INTEGER NOT NULL REFERENCES core_runs(number),
    job INTEGER NOT NULL REFERENCES core_jobs(number),
    folder TEXT NOT NULL UNIQUE,
    front_matter TEXT,
    intake TEXT,
    fit TEXT,
    commands TEXT NOT NULL DEFAULT '[]',
    proposals TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (run, job)
  );
  `,
  `
  ALTER TABLE core_jobs ADD COLUMN approval TEXT CHECK (approval IN ('asked', 'given'));
  `,
  `
  ALTER TABLE core_jobs ADD COLUMN open_at TEXT;
  ALTER TABLE core_applications ADD COLUMN attempt TEXT;
  `,
  `
  ALTER TABLE core_jobs ADD COLUMN failures INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE core_jobs ADD COLUMN failed_at TEXT;
  ALTER TABLE core_jobs ADD COLUMN retry_at TEXT;
  ALTER TABLE core_runs ADD COLUMN paused TEXT;
  `,
  `
  ALTER TABLE core_ledger ADD COLUMN channel TEXT NOT NULL DEFAULT 'manual' CHECK (channel IN ('manual', 'autopilot'));
  ALTER TABLE core_ledger ADD COLUMN contacts TEXT NOT NULL DEFAULT '';
  ALTER TABLE core_ledger ADD COLUMN notes TEXT NOT NULL DEFAULT '';
  ALTER TABLE core_ledger ADD COLUMN follow_up TEXT;
  UPDATE core_ledger SET channel = 'autopilot' WHERE number IN (SELECT number FROM core_ledger_names WHERE source IN ('sourcing', 'run_history'));
  `,
  `
  ALTER TABLE core_ledger ADD COLUMN deadline TEXT;
  `,
  `
  CREATE TABLE core_replies (
    id TEXT PRIMARY KEY,
    received_at TEXT NOT NULL,
    sender TEXT NOT NULL,
    class TEXT NOT NULL,
    job INTEGER REFERENCES core_ledger(number),
    candidates TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('applied', 'noted', 'to_confirm', 'confirmed', 'dismissed'))
  );
  CREATE TABLE core_mail (
    one INTEGER PRIMARY KEY CHECK (one = 1),
    requested_at TEXT,
    read_at TEXT,
    error TEXT
  );
  `,
  `
  CREATE TABLE core_edits (job INTEGER PRIMARY KEY, started_at TEXT NOT NULL);
  `,
  `
  CREATE TABLE core_sources (
    key TEXT PRIMARY KEY,
    off INTEGER NOT NULL,
    paused TEXT,
    failures INTEGER NOT NULL,
    last_read_at TEXT,
    postings INTEGER,
    error TEXT
  );
  `,
  `
  CREATE TABLE core_portal_reads (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    run INTEGER NOT NULL REFERENCES core_runs(number),
    site TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('queued', 'held', 'done', 'blocked', 'cancelled')),
    holder TEXT,
    expires_at TEXT,
    UNIQUE (run, site)
  );
  ALTER TABLE core_sourcing ADD COLUMN quota TEXT NOT NULL DEFAULT '{}';
  `,
  `
  CREATE TABLE core_facts (
    path TEXT NOT NULL,
    version INTEGER NOT NULL,
    content TEXT NOT NULL,
    who TEXT NOT NULL,
    note TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (path, version)
  );
  CREATE TRIGGER core_facts_no_edit BEFORE UPDATE ON core_facts
    BEGIN SELECT RAISE(ABORT, 'a version is never edited'); END;
  CREATE TRIGGER core_facts_no_delete BEFORE DELETE ON core_facts
    BEGIN SELECT RAISE(ABORT, 'a version is never deleted'); END;
  `,
  // The user's documents and upload rules, every version kept.
  `CREATE TABLE core_documents (file TEXT NOT NULL, version INTEGER NOT NULL, sha TEXT NOT NULL, bytes INTEGER NOT NULL, pages INTEGER NOT NULL, content BLOB NOT NULL, who TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (file, version));
   CREATE TRIGGER core_documents_no_edit BEFORE UPDATE ON core_documents BEGIN SELECT RAISE(ABORT, 'a document version is never edited'); END;
   CREATE TRIGGER core_documents_no_delete BEFORE DELETE ON core_documents BEGIN SELECT RAISE(ABORT, 'a document version is never removed'); END;
   CREATE TABLE core_document_rules (version INTEGER PRIMARY KEY, config TEXT NOT NULL, who TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL);
   CREATE TRIGGER core_document_rules_no_edit BEFORE UPDATE ON core_document_rules BEGIN SELECT RAISE(ABORT, 'a version of the rules is never edited'); END;
   CREATE TRIGGER core_document_rules_no_delete BEFORE DELETE ON core_document_rules BEGIN SELECT RAISE(ABORT, 'a version of the rules is never removed'); END;`,
  `
  CREATE TABLE core_told (event INTEGER NOT NULL);
  INSERT INTO core_told SELECT COALESCE(MAX(id), 0) FROM core_events;
  `,
  `
  CREATE TABLE core_routes (
    job INTEGER PRIMARY KEY REFERENCES core_jobs(number),
    pages INTEGER NOT NULL DEFAULT 0,
    system TEXT,
    site TEXT,
    url TEXT
  );
  `,
  // The settings of the user's documents, every version kept; they replace the upload rules.
  `CREATE TABLE core_document_settings (version INTEGER PRIMARY KEY, settings TEXT NOT NULL, who TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL);
   CREATE TRIGGER core_document_settings_no_edit BEFORE UPDATE ON core_document_settings BEGIN SELECT RAISE(ABORT, 'a version of the settings is never edited'); END;
   CREATE TRIGGER core_document_settings_no_delete BEFORE DELETE ON core_document_settings BEGIN SELECT RAISE(ABORT, 'a version of the settings is never removed'); END;`,
  // The user's answers to screening questions: one row an entry, its history in the events.
  `CREATE TABLE core_answers (id TEXT PRIMARY KEY, questions TEXT NOT NULL, answer TEXT NOT NULL, who TEXT NOT NULL, at TEXT NOT NULL);`,
  // The ledger becomes the one list of applications, so it holds what only the tracker did.
  `ALTER TABLE core_ledger ADD COLUMN folder TEXT NOT NULL DEFAULT '';
   ALTER TABLE core_ledger ADD COLUMN verdict TEXT NOT NULL DEFAULT '';
   ALTER TABLE core_ledger ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;`,
  // The evidence of each story, every version kept whole: its rows are written once and never changed.
  `CREATE TABLE core_stories (story TEXT NOT NULL, version INTEGER NOT NULL, kind TEXT NOT NULL, for_whom TEXT NOT NULL, dates TEXT NOT NULL, role TEXT NOT NULL, team TEXT NOT NULL, who TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (story, version));
  CREATE TABLE core_story_facts (story TEXT NOT NULL, version INTEGER NOT NULL, position INTEGER NOT NULL, fact TEXT NOT NULL, says TEXT NOT NULL, kind TEXT NOT NULL, tools TEXT NOT NULL, number_value TEXT, number_meaning TEXT, number_basis TEXT, number_source TEXT, PRIMARY KEY (story, version, fact));
  CREATE TABLE core_story_qualifiers (story TEXT NOT NULL, version INTEGER NOT NULL, fact TEXT NOT NULL, position INTEGER NOT NULL, qualifier TEXT NOT NULL, PRIMARY KEY (story, version, fact, position));
  CREATE TABLE core_story_facets (story TEXT NOT NULL, version INTEGER NOT NULL, position INTEGER NOT NULL, name TEXT NOT NULL, facts TEXT NOT NULL, PRIMARY KEY (story, version, name));
  CREATE TABLE core_story_absences (story TEXT NOT NULL, version INTEGER NOT NULL, position INTEGER NOT NULL, claim TEXT NOT NULL, PRIMARY KEY (story, version, position));
  CREATE TRIGGER core_stories_no_edit BEFORE UPDATE ON core_stories BEGIN SELECT RAISE(ABORT, 'a version of a story is never edited'); END;
  CREATE TRIGGER core_stories_no_delete BEFORE DELETE ON core_stories BEGIN SELECT RAISE(ABORT, 'a version of a story is never removed'); END;
  CREATE TRIGGER core_story_facts_no_edit BEFORE UPDATE ON core_story_facts BEGIN SELECT RAISE(ABORT, 'a version of a story is never edited'); END;
  CREATE TRIGGER core_story_facts_no_delete BEFORE DELETE ON core_story_facts BEGIN SELECT RAISE(ABORT, 'a version of a story is never removed'); END;
  CREATE TRIGGER core_story_qualifiers_no_edit BEFORE UPDATE ON core_story_qualifiers BEGIN SELECT RAISE(ABORT, 'a version of a story is never edited'); END;
  CREATE TRIGGER core_story_qualifiers_no_delete BEFORE DELETE ON core_story_qualifiers BEGIN SELECT RAISE(ABORT, 'a version of a story is never removed'); END;
  CREATE TRIGGER core_story_facets_no_edit BEFORE UPDATE ON core_story_facets BEGIN SELECT RAISE(ABORT, 'a version of a story is never edited'); END;
  CREATE TRIGGER core_story_facets_no_delete BEFORE DELETE ON core_story_facets BEGIN SELECT RAISE(ABORT, 'a version of a story is never removed'); END;
  CREATE TRIGGER core_story_absences_no_edit BEFORE UPDATE ON core_story_absences BEGIN SELECT RAISE(ABORT, 'a version of a story is never edited'); END;
  CREATE TRIGGER core_story_absences_no_delete BEFORE DELETE ON core_story_absences BEGIN SELECT RAISE(ABORT, 'a version of a story is never removed'); END;`,
  `
  ALTER TABLE core_applications ADD COLUMN written TEXT;
  `,
  // Stories agents proposed from story cards, each waiting for the user or already decided.
  `CREATE TABLE core_story_proposals (proposal INTEGER PRIMARY KEY, story TEXT NOT NULL, body TEXT NOT NULL, who TEXT NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL, why TEXT NOT NULL, decided_at TEXT);`,
  `
  ALTER TABLE core_applications ADD COLUMN brief TEXT;
  `,
  // The profile as one document per saved version, so an application can name what it was written from.
  `CREATE TABLE core_profile (version INTEGER PRIMARY KEY, data TEXT NOT NULL, who TEXT NOT NULL, at TEXT NOT NULL);`,
  // No job waits for a yes any more. One the gate held keeps its reasons as a failed check, so it
  // is never handed back unchanged; one held before its submit only for a yes may be handed back.
  // A ledger entry Queued takes the status its stage says, Drafting when it has no stage.
  `
  UPDATE core_jobs SET why = 'the gate''s checks failed: ' || substr(why, length('approve: ') + 1)
   WHERE approval = 'asked' AND state = 'needs_you' AND why LIKE 'approve: %';
  UPDATE core_jobs SET why = 'Otium no longer asks before sending (it asked: ' || substr(why, length('approve before submitting: ') + 1) || '). Hand it back to send it, or skip it.'
   WHERE approval = 'asked' AND state = 'needs_you' AND why LIKE 'approve before submitting: %';
  ALTER TABLE core_jobs DROP COLUMN approval;
  DROP TABLE core_edits;

  CREATE TEMP TABLE queued_now AS
  SELECT l.number,
         CASE
           WHEN j.state IS NULL THEN 'Drafting'
           WHEN j.state = 'needs_you' THEN 'NeedsYou'
           WHEN j.state IN ('closed', 'skipped') THEN 'Skipped'
           WHEN (CASE WHEN j.state = 'retrying' THEN j.stopped_at ELSE j.state END) = 'applied' THEN 'Submitted'
           WHEN (CASE WHEN j.state = 'retrying' THEN j.stopped_at ELSE j.state END) IN ('sourced', 'scored', 'selected', 'checked_open') THEN 'Evaluated'
           ELSE 'Drafting'
         END AS status
    FROM core_ledger l LEFT JOIN core_jobs j ON j.number = l.number
   WHERE l.status = 'Queued';
  INSERT INTO core_events (subject_kind, subject_id, kind, who, reason, change, at)
  SELECT 'job', 'job-' || number, 'job_status_changed', 'pipeline', 'Queued is no longer a status: the entry takes the one its stage says',
         json_object('from', 'Queued', 'to', status), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    FROM queued_now ORDER BY number;
  UPDATE core_ledger SET status = (SELECT q.status FROM queued_now q WHERE q.number = core_ledger.number), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
   WHERE number IN (SELECT number FROM queued_now);
  DROP TABLE queued_now;
  `,
  // The table of approved text versions now holds only story cards: the profile lives in core_profile.
  // The profile rows stay in it, as the history the one-time move reads.
  `ALTER TABLE core_facts RENAME TO core_story_cards;`,
  // One row per version of a role family's CV; only an approved version is ever tailored from.
  `CREATE TABLE core_base_cvs (
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    family TEXT NOT NULL,
    titles TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'retired')),
    content TEXT NOT NULL,
    who TEXT NOT NULL,
    at TEXT NOT NULL,
    approved_at TEXT,
    PRIMARY KEY (id, version)
  );
  CREATE UNIQUE INDEX core_base_cvs_one_approved ON core_base_cvs (id) WHERE status = 'approved';`,
  // The job list: every job found, once, its links and its words. A null fact is one the posting does not state.
  `CREATE TABLE found_jobs (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    merge_key TEXT NOT NULL,
    company TEXT NOT NULL,
    title TEXT NOT NULL,
    place TEXT NOT NULL,
    city TEXT NOT NULL,
    kind TEXT NOT NULL,
    level TEXT,
    work_mode TEXT,
    language TEXT,
    german TEXT,
    salary TEXT,
    authority INTEGER NOT NULL,
    content TEXT,
    posted_at TEXT,
    dated TEXT NOT NULL,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    closed INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    matched TEXT,
    fits TEXT
  );
  CREATE INDEX found_jobs_merge ON found_jobs (merge_key);
  CREATE INDEX found_jobs_seen ON found_jobs (last_seen);
  CREATE TABLE found_links (
    id TEXT PRIMARY KEY,
    job INTEGER NOT NULL REFERENCES found_jobs(number),
    source TEXT NOT NULL,
    board TEXT NOT NULL,
    url TEXT NOT NULL,
    page_url TEXT,
    company_page INTEGER NOT NULL,
    seen_at TEXT NOT NULL,
    gone INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX found_links_job ON found_links (job, gone, source);
  CREATE INDEX found_links_board ON found_links (source, board, gone);
  CREATE INDEX found_links_url ON found_links (url);
  CREATE VIRTUAL TABLE found_text USING fts5 (title, company, place, body, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3');`,
  `
  -- When Search reads by itself: a read the user asked for, and the days in a row a board was not found.
  ALTER TABLE core_sources ADD COLUMN asked INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE core_sources ADD COLUMN missing_days INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE core_sources ADD COLUMN missing_on TEXT;
  -- The agency's searches are named as every source is, so that they can be typed.
  -- Cut as bytes, since SQLite's text functions stop at the character they were joined with.
  UPDATE core_sources SET key = 'bundesagentur:' || CAST(substr(CAST(key AS BLOB), 15) AS TEXT) WHERE instr(key, char(0)) = 14;
  UPDATE core_sources_read SET key = 'bundesagentur:' || CAST(substr(CAST(key AS BLOB), 15) AS TEXT) WHERE instr(key, char(0)) = 14;
  -- A posting whose text cost a request of its own, as read, so that it is not asked for again.
  ALTER TABLE found_links ADD COLUMN detail TEXT;
  CREATE TABLE found_boards (
    key TEXT PRIMARY KEY,
    system TEXT NOT NULL,
    board TEXT NOT NULL,
    company TEXT NOT NULL,
    why TEXT NOT NULL,
    added_at TEXT NOT NULL,
    removed INTEGER NOT NULL
  );
  `,
  // Every source is read by this machine, so a run has no state of a set collected elsewhere to keep.
  "ALTER TABLE core_sourcing DROP COLUMN collection",
  // The CVs and letters made on request. `folder` holds the documents in use, `writing` the ones being written.
  `CREATE TABLE made_documents (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    job TEXT,
    posting TEXT NOT NULL,
    letter INTEGER NOT NULL,
    state TEXT NOT NULL,
    failure TEXT,
    folder TEXT,
    writing TEXT,
    result TEXT,
    asked_at TEXT NOT NULL,
    made_at TEXT
  );
  CREATE UNIQUE INDEX made_documents_job ON made_documents (job) WHERE job IS NOT NULL;`,
  // The applications the user asked for by hand, in the order they are worked. Their tasks and
  // application records belong to no run, so both tables take a row without one.
  `CREATE TABLE asked_applications (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    job INTEGER NOT NULL UNIQUE REFERENCES core_jobs(number),
    posting TEXT NOT NULL,
    warnings TEXT NOT NULL,
    asked_at TEXT NOT NULL
  );
  CREATE TABLE tasks_next (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    run INTEGER REFERENCES core_runs(number),
    job INTEGER NOT NULL REFERENCES core_jobs(number),
    kind TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('queued', 'held', 'done', 'failed', 'expired', 'cancelled')),
    holder TEXT,
    expires_at TEXT
  );
  INSERT INTO tasks_next (number, run, job, kind, state, holder, expires_at) SELECT number, run, job, kind, state, holder, expires_at FROM core_tasks;
  DROP TABLE core_tasks;
  ALTER TABLE tasks_next RENAME TO core_tasks;
  CREATE UNIQUE INDEX core_tasks_one_per_job ON core_tasks (job) WHERE state IN ('queued', 'held');
  CREATE UNIQUE INDEX core_tasks_one_per_holder ON core_tasks (holder) WHERE state = 'held';
  CREATE TABLE applications_next (
    run INTEGER REFERENCES core_runs(number),
    job INTEGER NOT NULL REFERENCES core_jobs(number),
    folder TEXT NOT NULL UNIQUE,
    front_matter TEXT,
    intake TEXT,
    fit TEXT,
    commands TEXT NOT NULL DEFAULT '[]',
    proposals TEXT NOT NULL DEFAULT '[]',
    attempt TEXT,
    written TEXT,
    brief TEXT,
    PRIMARY KEY (run, job)
  );
  INSERT INTO applications_next (run, job, folder, front_matter, intake, fit, commands, proposals, attempt, written, brief)
    SELECT run, job, folder, front_matter, intake, fit, commands, proposals, attempt, written, brief FROM core_applications;
  DROP TABLE core_applications;
  ALTER TABLE applications_next RENAME TO core_applications;
  CREATE UNIQUE INDEX core_applications_asked ON core_applications (job) WHERE run IS NULL;`,
  // Autopilot: its switch, off until the user turns it on, and the jobs it took from the list.
  // `now_since` is set while the user asked for a round without the switch; `paused` and `lacking`
  // say what the work waits for. A found job may leave the list later, so nothing refers to it.
  `CREATE TABLE autopilot (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    is_on INTEGER NOT NULL DEFAULT 0,
    practice INTEGER NOT NULL DEFAULT 0,
    now_since TEXT,
    paused TEXT,
    lacking TEXT,
    answered_at TEXT,
    changed_at TEXT
  );
  INSERT INTO autopilot (id) VALUES (1);
  CREATE TABLE autopilot_jobs (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    job INTEGER NOT NULL UNIQUE REFERENCES core_jobs(number),
    found INTEGER NOT NULL UNIQUE,
    search TEXT NOT NULL,
    posting TEXT NOT NULL,
    score REAL NOT NULL,
    breakdown TEXT NOT NULL,
    taken_at TEXT NOT NULL
  );`,
  // Runs are gone: every job one worked goes on in Autopilot where it stood, with what its newest
  // run knew of it, and a run's posting has no number in the job list and no saved search. A task
  // an agent still held is left to run out, which is what decides whether anything was sent. The
  // runs, their events and the number each application was made in stay to be read.
  `CREATE TABLE autopilot_jobs_next (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    job INTEGER NOT NULL UNIQUE REFERENCES core_jobs(number),
    found INTEGER UNIQUE,
    search TEXT,
    posting TEXT NOT NULL,
    score REAL,
    breakdown TEXT,
    taken_at TEXT NOT NULL
  );
  INSERT INTO autopilot_jobs_next (job, posting, score, breakdown, taken_at)
    SELECT p.job, p.posting, p.score, p.breakdown, r.started_at
    FROM core_postings p JOIN core_runs r ON r.number = p.run JOIN core_jobs j ON j.number = p.job
    WHERE p.outcome = 'selected'
    AND p.rowid = (SELECT q.rowid FROM core_postings q WHERE q.job = p.job AND q.outcome = 'selected' ORDER BY q.run DESC, q.rowid DESC LIMIT 1)
    AND p.job NOT IN (SELECT job FROM asked_applications UNION ALL SELECT job FROM autopilot_jobs)
    ORDER BY p.run, p.job;
  INSERT INTO autopilot_jobs_next (job, found, search, posting, score, breakdown, taken_at)
    SELECT job, found, search, posting, score, breakdown, taken_at FROM autopilot_jobs ORDER BY number;
  DROP TABLE autopilot_jobs;
  ALTER TABLE autopilot_jobs_next RENAME TO autopilot_jobs;
  DROP TABLE core_postings;
  DROP TABLE core_sources_read;
  DROP TABLE core_sourcing;
  UPDATE core_tasks SET run = NULL WHERE state IN ('queued', 'held');
  INSERT INTO core_events (subject_kind, subject_id, kind, who, reason, change, at)
    SELECT 'run', 'run-' || number, 'run_closed', 'pipeline', 'Otium has no runs any more; what was left goes on in Autopilot',
           json_object('from', status, 'to', 'closed'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    FROM core_runs WHERE status <> 'closed' ORDER BY number;
  UPDATE core_runs SET status = 'closed', paused = NULL WHERE status <> 'closed';
  CREATE TABLE portal_reads_next (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    run INTEGER REFERENCES core_runs(number),
    site TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('held', 'done', 'blocked', 'expired', 'cancelled')),
    holder TEXT,
    claimed_at TEXT,
    expires_at TEXT
  );
  INSERT INTO portal_reads_next (number, run, site, state, holder, expires_at)
    SELECT number, run, site, CASE WHEN state IN ('queued', 'held') THEN 'cancelled' ELSE state END, holder, expires_at FROM core_portal_reads;
  DROP TABLE core_portal_reads;
  ALTER TABLE portal_reads_next RENAME TO core_portal_reads;
  CREATE UNIQUE INDEX core_portal_reads_one ON core_portal_reads (state) WHERE state = 'held';`,
  `CREATE TABLE core_setup (
    one INTEGER PRIMARY KEY CHECK (one = 1),
    at TEXT NOT NULL,
    later TEXT NOT NULL,
    first INTEGER NOT NULL,
    finished_at TEXT
  );`,
];

/** One write transaction; the lock is taken first so a check and its change cannot be split by another process. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Runs one job's work inside a transaction: when it throws, what it wrote is undone and `failed` records why. */
export function isolated<T>(db: DatabaseSync, work: () => T, failed: (failure: string) => T): T {
  db.exec("SAVEPOINT job");
  try {
    const result = work();
    db.exec("RELEASE job");
    return result;
  } catch (error) {
    db.exec("ROLLBACK TO job; RELEASE job");
    return failed(errorMessage(error));
  }
}

/** Opens (creating if needed) otium.db of a user data directory and applies the migrations it lacks. */
export function openCoreDatabase(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, "otium.db"));
  db.exec("PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  const moved = transaction(db, () => {
    db.exec("CREATE TABLE IF NOT EXISTS core_migrations (number INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
    const done = Number((db.prepare("SELECT COALESCE(MAX(number), 0) AS n FROM core_migrations").get() as { n: number }).n);
    MIGRATIONS.slice(done).forEach((sql, i) => {
      db.exec(sql);
      db.prepare("INSERT INTO core_migrations (number, applied_at) VALUES (?, ?)").run(done + i + 1, new Date().toISOString());
    });
    carryOldRules(db);
    return moveTracker(db, dataDir);
  });
  moved();
  // After the transaction: the backup it takes cannot be made inside one.
  migrateProfile(db, dataDir);
  migrateSearches(db);
  migrateQueries(db);
  migrateModes(db);
  // After the profile move, which reads the stories.
  transaction(db, () => retireStories(db, dataDir));
  return db;
}
