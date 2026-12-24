// One-time moves of stored settings to the keys and values of today, run when the settings open.
// Each move is noted in the settings' own meta table, so it runs once and a value the user sets
// afterwards is never overwritten. It owns the old names; nothing else should mention them.

import type { DatabaseSync } from "node:sqlite";

type Row = { value: string };

/** What an old provider of the writer or judge is called now; null drops the value, so the default applies. */
const providerNow = (old: unknown): string | null => (old === "claude" || old === "codex" ? "claude" : old === "endpoint" ? "lisa" : null);

/**
 * The writer and the judge moved from `tailoring.writer` and `tailoring.judge` (claude, codex,
 * endpoint, off) to `models.writer` and `models.judge` (claude, lisa, local). Codex has no place
 * any more, so a role that ran on it goes to Claude Code with its default model, and a judge that
 * was off gets the new default: the judge is always on.
 */
function modelRoles(db: DatabaseSync, now: string): void {
  const read = (key: string): unknown => {
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as Row | undefined;
    return row === undefined ? undefined : JSON.parse(row.value);
  };
  const put = (key: string, value: unknown): void => {
    if (read(key) !== undefined) return;
    db.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'migration')").run(key, JSON.stringify(value), now);
    db.prepare("INSERT INTO settings_history (key, old_value, new_value, changed_at, changed_by) VALUES (?, NULL, ?, ?, 'migration')").run(key, JSON.stringify(value), now);
  };
  for (const role of ["writer", "judge"] as const) {
    const provider = providerNow(read(`tailoring.${role}`));
    const model = read(`tailoring.${role}_model`);
    if (provider !== null) put(`models.${role}`, provider);
    // A model named for Codex means nothing on Claude Code.
    if (typeof model === "string" && model !== "" && read(`tailoring.${role}`) !== "codex") put(`models.${role}_model`, model);
    db.prepare("DELETE FROM settings WHERE key IN (?, ?)").run(`tailoring.${role}`, `tailoring.${role}_model`);
  }
}

/** The settings only runs had, gone with them: a value kept for one would name a setting that does not exist. */
const OF_RUNS = [
  "search.batch_size", "search.early_select_score", "search.route_board_jobs", "search.discovery_budget_minutes", "search.registry.validate_limit",
  "search.shares.portals", "search.shares.agency", "search.shares.company_boards", "search.budgets.portals", "search.budgets.agency", "search.budgets.company_boards",
  "pipeline.max_rounds", "health.stuck_hours",
];

function noRuns(db: DatabaseSync): void {
  const drop = db.prepare("DELETE FROM settings WHERE key = ?");
  for (const key of OF_RUNS) drop.run(key);
}

const MOVES: [name: string, move: (db: DatabaseSync, now: string) => void][] = [["model-roles", modelRoles], ["no-runs", noRuns]];

/** Runs the moves that have not run yet, in one transaction. */
export function migrateSettings(db: DatabaseSync, now: Date): void {
  const done = (name: string): boolean => db.prepare("SELECT 1 FROM settings_meta WHERE name = ?").get(`migrated:${name}`) !== undefined;
  const pending = MOVES.filter(([name]) => !done(name));
  if (pending.length === 0) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [name, move] of pending) {
      move(db, now.toISOString());
      db.prepare("INSERT INTO settings_meta (name, value) VALUES (?, ?)").run(`migrated:${name}`, now.toISOString());
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
