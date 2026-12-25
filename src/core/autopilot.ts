// Autopilot's own work: while it is on, it takes the best new jobs of the list, a few at a time,
// and puts them on the way every other job goes. Owns which job is next, also to show it before it is taken, and when a round the user
// asked for is over. Search fills the list, the stages do the work; it is the only place that
// scores a posting.

import type { DatabaseSync } from "node:sqlite";

import { scorePosting, type ScoreBreakdown } from "../discovery/scoring.ts";
import { loadSearch, type SearchConfig } from "../discovery/search.ts";
import type { Posting } from "../jobs/posting.ts";
import { answeredLogisticsOf, applyingFor, skillsOf } from "../profile/facts.ts";
import type { Profile, SavedSearch } from "../profile/profile.ts";
import { keptProfile } from "../profile/store.ts";
import { fittingJobs, foundPosting } from "../search/find.ts";
import { matchFound } from "../search/fits.ts";
import { offWords } from "../settings/parts.ts";
import { Settings } from "../settings/store.ts";
import { sha256Hex } from "../util/hash.ts";
import { autopilotOf, holdsBack, localTime, takenJobs, underWay, usedToday } from "./autopilot-state.ts";
import { endRound, setLacking } from "./autopilot-switch.ts";
import { boardsOf, jobsHeldByBoards } from "./boards.ts";
import type { Change } from "./change.ts";
import type { Places } from "./command.ts";
import { transaction } from "./db.ts";
import { findInLedger } from "./ledger.ts";
import { moduleStates } from "./modules.ts";
import { passAsFresh } from "./open-check.ts";
import { runHealth, type Health } from "./preflight/health.ts";
import { askedFor } from "./source-state.ts";
import { addSourced, advance } from "./stages.ts";
import { syncTask } from "./tasks.ts";

const MINUTE_MS = 60_000;
/** A round waits this long for the reads it asked for; a source that takes longer is read for the next. */
const READS_MS = 30 * MINUTE_MS;

/** The searches Autopilot applies for; one saved from the list's filters only ever shows jobs. */
export const applyingSearches = (profile: Profile | undefined): SavedSearch[] => (profile ? applyingFor(profile).searches.filter((s) => s.enabled && !s.filters) : []);

/** A job of the list that may be taken, with the searches it fits. */
interface Candidate {
  number: number;
  searches: string[];
  breakdown: ScoreBreakdown;
}

/** What tailoring and applying need from outside Otium before a job is worth starting. The agent's model and the mailbox are waited for by the job itself. */
const NEEDED = ["writer model", "judge model", "cv browser", "proxy chrome"];

/** Says what tailoring or applying lacks, in words for the user, or null. What is outside Otium is asked again after half an hour, and after five minutes when it was missing. */
export function lackingFor(db: DatabaseSync, places: Places): (at: Date) => Promise<string | null> {
  let health: Health[] = [];
  return async (at) => {
    if (applyingSearches(keptProfile(db)?.profile).length === 0) return "No saved search applies to its jobs. Choose what happens with a match under Jobs, Saved searches.";
    const fresh = health.filter((h) => at.getTime() - Date.parse(h.at) < (h.level === "fail" ? 5 : 30) * MINUTE_MS);
    const old = NEEDED.filter((name) => !fresh.some((h) => h.name === name));
    health = old.length > 0 ? [...fresh, ...(await runHealth(db, places, at, old))] : fresh;
    const lacks = moduleStates(db, places, health).flatMap((m) => (m.module === "search" ? m.lacks.filter(({ what }) => what === offWords("search").what) : m.lacks));
    return lacks.length === 0 ? null : [...new Set(lacks.map(({ what, fix }) => `${what} ${fix}`.trim()))].join(" ");
  };
}

/** Kept per database, since a look every few seconds would otherwise score the whole list each time. */
const SCORES = new WeakMap<DatabaseSync, Map<number, { key: string; breakdown: ScoreBreakdown | null }>>();

/** The open jobs of the applying searches with their scores, best first; one Autopilot took already or whose text is missing is left out. */
function scoredJobs(db: DatabaseSync, settings: Settings, profile: Profile, at: Date): Candidate[] {
  const scores = SCORES.get(db) ?? new Map<number, { key: string; breakdown: ScoreBreakdown | null }>();
  SCORES.set(db, scores);
  const searches = applyingSearches(profile);
  const search = loadSearch(settings, { ...profile, searches });
  const [logistics, skills] = [answeredLogisticsOf(profile), skillsOf(profile)];
  matchFound(db, settings, profile, at);
  const by = sha256Hex(JSON.stringify([search, logistics, skills, at.toISOString().slice(0, 10)] satisfies [SearchConfig, ...unknown[]]));
  const taken = new Set(takenJobs(db).map((t) => t.found));
  const open = fittingJobs(db, searches, search.keepDays, at).filter((j) => !taken.has(j.number));
  const scored: Candidate[] = [];
  for (const j of open) {
    const key = `${by} ${j.content}`;
    let kept = scores.get(j.number);
    if (kept?.key !== key) {
      const posting = foundPosting(db, j.number);
      // Without its text a job can neither be judged nor written for; it is looked at again once the text is read.
      kept = { key, breakdown: posting && posting.description.trim() !== "" ? scorePosting(posting, logistics, search, skills, at) : null };
      scores.set(j.number, kept);
    }
    if (kept.breakdown) scored.push({ number: j.number, searches: j.searches, breakdown: kept.breakdown });
  }
  const listed = new Set(open.map((j) => j.number));
  for (const number of scores.keys()) if (!listed.has(number)) scores.delete(number);
  return scored.sort((a, b) => b.breakdown.total - a.breakdown.total || b.number - a.number);
}

export interface InLine {
  number: number;
  /** The saved search it would be taken for. */
  search: string;
  score: number;
  posting: Posting;
}

/**
 * The jobs Autopilot takes next, in its order, at most `most`, as if every place of the day were
 * free but for the searches' shares, and the scores of all that wait, below the lowest match too.
 */
export function nextInLine(db: DatabaseSync, places: Places, at: Date, most: number): { jobs: InLine[]; scores: number[] } {
  const profile = keptProfile(db)?.profile;
  const searches = applyingSearches(profile);
  if (!profile || searches.length === 0) return { jobs: [], scores: [] };
  const { pacing } = boardsOf(places);
  const settings = Settings.open(places.dataDir);
  let waiting: Candidate[];
  try {
    waiting = scoredJobs(db, settings, profile, at);
  } finally {
    settings.close();
  }
  const known = new Set<Candidate>();
  const room = roomOf(searches, pacing.autopilot.daily, usedToday(db, at.toISOString()));
  let list = waiting.filter((j) => j.breakdown.total >= pacing.autopilot.minScore);
  const jobs: InLine[] = [];
  while (jobs.length < most) {
    const next = nextOf(list, room, true);
    if (!next) break;
    list = list.filter((j) => j !== next.job);
    const posting = foundPosting(db, next.job.number);
    if (!posting || findInLedger(db, roleOf(posting))) {
      known.add(next.job);
      continue;
    }
    room.took(next.search);
    jobs.push({ number: next.job.number, search: next.search, score: next.job.breakdown.total, posting });
  }
  return { jobs, scores: waiting.filter((j) => !known.has(j)).map((j) => j.breakdown.total) };
}

/** Takes the next jobs whenever there is room for them; the function returned is one look, which does nothing while Autopilot is off or nothing changed since the last. */
export function takeJobs(db: DatabaseSync, places: Places, now: () => Date): () => Promise<void> {
  const lacking = lackingFor(db, places);
  const changes = db.prepare("SELECT total_changes() AS own, (SELECT data_version FROM pragma_data_version) AS others");
  let seen = "";
  let lookedAt = 0;

  return async () => {
    const a = autopilotOf(db);
    if (!a.on && a.nowSince === null) return;
    const at = now();
    const { own, others } = changes.get() as { own: number; others: number };
    const state = `${own} ${others}`;
    if (state === seen && Math.abs(at.getTime() - lookedAt) < MINUTE_MS) return;
    [seen, lookedAt] = [state, at.getTime()];

    const boards = boardsOf(places);
    const { pacing } = boards;
    if (holdsBack(db, pacing, at.toISOString()) !== null) return;
    const profile = keptProfile(db)?.profile;
    const used = usedToday(db, at.toISOString());
    const waiting = new Set(jobsHeldByBoards(db, boards, at.toISOString()).map((w) => w.jobId));
    const active = underWay(db).filter((t) => !t.stuck && !waiting.has(t.job)).length;
    const readsDone = a.nowSince === null || askedFor(db).size === 0 || at.getTime() - Date.parse(a.nowSince) > READS_MS;
    const evening = localTime(at.toISOString(), pacing.timezone).hour >= pacing.autopilot.eveningHour;
    const handOver = evening || (a.nowSince !== null && readsDone);

    let list: Candidate[] = [];
    if (profile && applyingSearches(profile).length > 0 && used.all < pacing.autopilot.daily) {
      const settings = Settings.open(places.dataDir);
      try {
        list = scoredJobs(db, settings, profile, at).filter((j) => j.breakdown.total >= pacing.autopilot.minScore);
      } finally {
        settings.close();
      }
    }
    const room = roomOf(applyingSearches(profile), pacing.autopilot.daily, used);
    const nothing = nextOf(list, room, handOver) === null && active === 0;
    const c: Change = { db, who: "pipeline", reason: "", at: at.toISOString() };
    if (nothing && a.nowSince !== null && readsDone) {
      transaction(db, () => endRound({ ...c, reason: used.all >= pacing.autopilot.daily ? "the daily number is reached" : "nothing is left to apply to" }));
      if (!a.on) return;
    }
    if (nothing && a.lacking === null) return;
    const lacks = await lacking(at);
    transaction(db, () => {
      // It may have been switched off while the checks ran.
      const current = autopilotOf(db);
      if ((!current.on && current.nowSince === null) || holdsBack(db, pacing, c.at) !== null) return;
      setLacking(c, lacks);
      if (lacks !== null) return;
      for (let free = Math.min(pacing.autopilot.atATime - active, pacing.autopilot.daily - used.all); free > 0; ) {
        const next = nextOf(list, room, handOver);
        if (!next) return;
        list = list.filter((j) => j !== next.job);
        if (!take(c, next.job, next.search)) continue;
        room.took(next.search);
        free--;
      }
    });
  };
}

interface Room {
  /** Whether a search's own share, or for one without a share what the shares leave, has a place. */
  has(search: string): boolean;
  took(search: string): void;
}

function roomOf(searches: SavedSearch[], daily: number, used: ReturnType<typeof usedToday>): Room {
  const shares = new Map(searches.map((s) => [s.id, s.dailyShare]));
  const counts = new Map(used.bySearch);
  const unshared = daily - searches.reduce((sum, s) => sum + (s.dailyShare ?? 0), 0);
  return {
    has(search) {
      const share = shares.get(search) ?? null;
      if (share !== null) return (counts.get(search) ?? 0) < share;
      return searches.reduce((sum, s) => sum + (s.dailyShare === null ? (counts.get(s.id) ?? 0) : 0), 0) < unshared;
    },
    took: (search) => void counts.set(search, (counts.get(search) ?? 0) + 1),
  };
}

/** The best job a search still has a place for; when shares are handed over and none has, the best job there is. */
function nextOf(list: Candidate[], room: Room, handOver: boolean): { job: Candidate; search: string } | null {
  for (const job of list) {
    const search = job.searches.find((s) => room.has(s));
    if (search !== undefined) return { job, search };
  }
  const job = handOver ? list[0] : undefined;
  return job ? { job, search: job.searches[0] as string } : null;
}

const roleOf = ({ company, title, applyUrl }: Posting): { company: string; role: string; url: string } => ({ company, role: title, url: applyUrl });

/** Puts a job on its way for a search; false when it has left the list or the ledger already has the role. Call it inside a transaction: the ledger is asked and written under one lock. */
function take(change: Change, job: Candidate, search: string): boolean {
  const { breakdown } = job;
  const posting = foundPosting(change.db, job.number);
  if (!posting) return false;
  const role = roleOf(posting);
  if (findInLedger(change.db, role)) return false;
  const c = { ...change, reason: `taken by Autopilot for ${search} (score ${breakdown.total})` };
  const { source, board, title, location, applyUrl } = posting;
  const id = addSourced(c, role, { tookIn: { search, source, board }, produced: { postingId: posting.id, title, location, applyUrl } });
  advance(c, id, "scored", { tookIn: { postingId: posting.id }, produced: { score: breakdown.total, breakdown } });
  advance(c, id, "selected", { tookIn: { score: breakdown.total }, produced: { why: c.reason } });
  c.db.prepare("INSERT INTO autopilot_jobs (job, found, search, posting, score, breakdown, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(Number(id.slice(4)), job.number, search, JSON.stringify(posting), breakdown.total, JSON.stringify(breakdown), c.at);
  passAsFresh(c, id, posting);
  syncTask(c, id);
  return true;
}
