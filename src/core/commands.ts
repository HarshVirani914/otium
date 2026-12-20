// The command list: the only place a command is defined. The agent tools, the dashboard's
// HTTP API and the CLI are generated from it, so a command added here appears on all of
// them with the same inputs and refusals. Owns names, schemas and who may give each; the
// work is in the module a handler calls.

import { artefactFolders, retentionShape, sweep } from "./retention.ts";
import { join, resolve } from "node:path";

import { z } from "zod";

import { loadSearch } from "../discovery/search.ts";
import { SITES, type Site } from "../pacing/config.ts";
import { Settings } from "../settings/store.ts";

import { boardOf, boardShape } from "./board.ts";
import { applyOrigins } from "../applying/runbook.ts";
import { siteOfUrl } from "../boards/sites.ts";
import { boardsHeld, boardsOf, jobsHeldByBoards } from "./boards.ts";
import { carryOver } from "./carry.ts";
import { ANSWER_COMMANDS } from "./answer-commands.ts";
import { JOB_ACCOUNT_COMMANDS } from "./job-accounts.ts";
import { JOB_DOCUMENT_COMMANDS } from "./job-documents.ts";
import { PROVISIONAL_COMMANDS } from "./provisional-commands.ts";
import { changing, reading, working, type Command, type Hints, type Places } from "./command.ts";
import { agentBusy, agentSettings } from "./agent-wake.ts";
import { appendEvent, eventShape, eventsOf } from "./events.ts";
import { EVIDENCE_COMMANDS } from "./evidence-commands.ts";
import { PROFILE_COMMANDS } from "../profile/commands.ts";
import { STORY_MOVE_COMMANDS } from "./story-move-commands.ts";
import { checkFolder, exportTables, writeExport } from "./export.ts";
import { addDocument, documentListShape, documentOf, exportDocuments, hasDocuments, incoming, listDocuments, pagesOf, perLanguageShape, readForSeed, removeDocument, restoreDocument, seedDocuments, setBuilt, setDocument, setOrder } from "./documents.ts";
import { exportFacts, factDetailShape, factOf, factShape, importFacts, listFacts, restoreFact, saveFact } from "./facts.ts";
import { addByHand, applicationShape, applications, APPLICATION_STATUSES, updateApplication, importOldStores, importShape, imports, jobShape, ledgerJob, ledgerJobs, reportShape } from "./ledger.ts";
import { letterOf, paragraphShape } from "./letter.ts";
import { DAYS, readSchedule, removeSchedule, setSchedule, type Schedule } from "./schedule.ts";
import { harnessConnects, listHarnesses, skillsStillUsed } from "./harnesses.ts";
import { HARNESSES } from "../harnesses/index.ts";
import type { HarnessDefinition, Target } from "../harnesses/types.ts";
import { harnessFor, idsWith, targetOf, type Installed } from "./plugins.ts";
import { remindersFor } from "./reminders.ts";
import { askForMail, mailShape, mailState, readReplyMail, replies, replyShape, replyToRead, settleReply } from "./replies.ts";
import { appendHealth, blocking, healthShape, latestHealth, recordHealth, runHealth } from "./preflight/health.ts";
import { environmentOf, preflightShape, refusalOf, runPreflight } from "./preflight/preflight.ts";
import { modelUsage, usageShape } from "./model-usage.ts";
import { systemEvents } from "./system-events.ts";
import { readRunHistory, type Reading } from "./old-stores.ts";
import { Refusal } from "./refusal.ts";
import { DROP_CAUSES, dropJob, handBackJob, jobRecord, jobsWaiting, recordShape, retryJob, skipJob, waitingShape } from "./stages.ts";
import { shownShape, showingOf, showTab } from "./show-tab.ts";
import { shareShape, sharesEdit, sharesInput, sharesOf } from "./shares.ts";
import { addBoard, findBoard, listedBoards, previewBoard, previewShape, removeBoard } from "./own-boards.ts";
import { addSearch, changeSearch, savedSearches, savedSearchShape, withSettings } from "./portal-searches.ts";
import { entryOf, forgetSource, portalEntry, sourceState, sourceStateShape, switchSource } from "./source-state.ts";
import { sourceKey } from "./sources/list.ts";
import { configuredSources, type Configured } from "./sourcing.ts";
import { TASK_COMMANDS } from "./task-commands.ts";
import { cancelTasks, renewTasks } from "./tasks.ts";
import { closeRun, findRun, latestRun, resumeRun, runShape, startRun, stopRun, type Change } from "./runs.ts";
import { OUTCOMES, postingEntries, postingEntryShape, retryFailedSourcing, sourcingOf, sourcingShape } from "./sourcing-store.ts";

const reason = z.string().trim().min(1).max(500).optional().describe("Why, kept in the event log.");
const boardAddress = z.string().trim().min(1).max(2000).describe("The address of a career page or of a board on an applicant tracking system.");
const searchName = z.string().describe("The search, as list_searches names it.");

const onSearch = (change: Change, id: string, kind: string, why: string | undefined, to: string): void =>
  appendEvent(change.db, { subject: { kind: "source", id }, kind, who: change.who, reason: why ?? "", change: { from: null, to }, at: change.at });

/** Everything the list of sources names: the portals first, then what the pipeline reads. */
const entries = (configured: Configured) => [...configured.portals.map(portalEntry), ...configured.sources.map(entryOf)];

const runId = z.string().optional().describe("The run, for example run-3; without it, the open one.");
const oneRun = z.strictObject({ run: runShape });
const jobId = z.string().describe("The job, for example job-3.");
const oneJob = z.strictObject({ job_id: jobId, reason });

/** A command that moves one job and answers with its record. */
function onJob(name: string, title: string, description: string, hints: Hints, act: (change: Change, id: string) => void): Command {
  return changing({
    name,
    title,
    description,
    ...hints,
    givenBy: "both",
    input: oneJob,
    output: recordShape,
    handle: (change, input) => {
      act(change, input.job_id);
      return jobRecord(change.db, input.job_id);
    },
  });
}

const factPath = z.string().trim().min(1).max(300).describe("profile/personal_profile.yml, or a story card as stories/<name>.yml.");

const documentFile = z.string().trim().min(1).max(200).describe("The document's file name, as list_documents gives it.");

/** Where the user's facts and documents are, with the environment the settings give. */
function factPlaces(places: Places): { dataDir: string; env: Record<string, string | undefined> } {
  const settings = Settings.open(places.dataDir);
  try {
    return { dataDir: places.dataDir, env: environmentOf(places, settings) };
  } finally {
    settings.close();
  }
}

/** The harnesses commands may name: the registry's, unless a test gives its own. */
const registry = (places: Places): readonly HarnessDefinition[] => places.harnesses ?? HARNESSES;

/** A harness id; the ones that fit are named when it is not one, by the command's check against the registry. */
const harnessId = (capability: "plugin" | "run", extra: string[] = []): z.ZodString => z.string().describe(`One of: ${[...idsWith(capability), ...extra].join(", ")}.`);

const scheduleShape = z.strictObject({
  harness: z.string(),
  days: z.array(z.enum(DAYS)),
  time: z.string(),
  dryRun: z.boolean(),
  wrapper: z.string(),
  lastStart: z.strictObject({ at: z.string(), ok: z.boolean(), exit: z.number().int(), log: z.string() }).nullable(),
});

const describeSchedule = (s: Schedule): string => `${s.harness} ${s.dryRun ? "dry" : "live"} ${s.days.join(",")} ${s.time}`;

export const COMMANDS: readonly Command[] = [
  ...ANSWER_COMMANDS,
  ...EVIDENCE_COMMANDS,
  ...PROFILE_COMMANDS,
  ...STORY_MOVE_COMMANDS,
  ...PROVISIONAL_COMMANDS,
  ...JOB_DOCUMENT_COMMANDS,
  ...JOB_ACCOUNT_COMMANDS,
  changing({
    name: "start_run",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Start run",
    description:
      "Start a new run, which carries over the jobs earlier runs left unfinished and then sources, scores and selects what fills the batch; get_status shows how far it is. A stopped run is closed first: a job it was applying to goes back to staged if nothing was sent, or to the user if Submit was clicked. With dry_run true nothing is ever submitted. Refused while a run is running, and when a required preflight check fails. Portals that are not logged in are left out of the run.",
    givenBy: "both",
    input: z.strictObject({ dry_run: z.boolean().default(false), reason }),
    output: z.strictObject({ run: runShape, preflight: preflightShape, health: z.array(healthShape) }),
    before: async (places, now, db) => {
      const preflight = runPreflight(places, now);
      // Recorded apart from the start, so that a refused start still leaves what was found.
      const health = await runHealth(db, places, now);
      recordHealth(db, health, "pipeline");
      return { preflight, health };
    },
    handle: (change, input, { preflight, health }) => {
      // A stopped run would otherwise hold its jobs forever: it is closed, and its jobs carried over.
      const open = latestRun(change.db);
      if (open?.status === "stopped") {
        closeRun({ ...change, reason: "a new run was started" }, open.id);
        cancelTasks(change, open.id);
      }
      // The run is started first, so that an open run is what a refusal names; a failed check rolls it back.
      const run = startRun(change, input.dry_run, preflight.leftOut);
      const stops = blocking(health);
      if (!preflight.ok || stops.length > 0) throw new Refusal(refusalOf(preflight, stops));
      carryOver(change, run.id);
      return { run, preflight, health };
    },
  }),
  reading({
    name: "model_usage",
    title: "Model usage",
    description: "What the models were asked, summed per run and per job and split by role: calls, failures, seconds and tokens where the backend said them (Claude Code does not). Pass a run to see only its calls.",
    givenBy: "both",
    input: z.strictObject({ run: z.string().optional() }),
    output: z.strictObject({ runs: z.array(usageShape), jobs: z.array(usageShape) }),
    handle: (db, input) => modelUsage(db, input.run),
  }),
  reading({
    name: "health",
    title: "Health",
    description:
      "The latest result of every health check (browsers, mailbox, models, schedule, a stopped run with jobs left half done), with what to do about each that is not ok, and the newest loop errors and service starts and stops. Reads only; check_health runs the checks anew.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ health: z.array(healthShape), events: z.array(eventShape) }),
    handle: (db) => ({ health: latestHealth(db), events: systemEvents(db, 20) }),
  }),
  changing({
    name: "check_health",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Check health",
    description: "Run every health check now and record the results; health reads them back. A required check that fails would stop the next run from starting.",
    givenBy: "both",
    input: z.strictObject({ reason }),
    output: z.strictObject({ health: z.array(healthShape) }),
    before: (places, now, db) => runHealth(db, places, now),
    handle: (change, _input, health) => {
      appendHealth(change.db, health, change.who);
      return { health };
    },
  }),
  reading({
    name: "preflight",
    title: "Preflight",
    description: "The checklist a run must pass before it starts: what is missing, what to do about it, and which portals would be left out.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ preflight: preflightShape }),
    handle: (_db, _input, places, now) => ({ preflight: runPreflight(places, now) }),
  }),
  changing({
    name: "stop_run",
    destructive: false,
    idempotent: true,
    title: "Stop run",
    description: "Stop the running run. It can then be resumed or closed.",
    givenBy: "both",
    input: z.strictObject({ run_id: runId, reason }),
    output: oneRun,
    handle: (change, input) => ({ run: stopRun(change, input.run_id) }),
  }),
  changing({
    name: "resume_run",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Resume run",
    description: "Resume a stopped run; sourcing goes on with the sources not read yet, and one that failed is tried again. A closed run is never resumed.",
    givenBy: "both",
    input: z.strictObject({ run_id: runId, reason }),
    output: oneRun,
    handle: (change, input) => {
      const run = resumeRun(change, input.run_id);
      retryFailedSourcing(change.db, run.id);
      renewTasks(change, run.id);
      return { run };
    },
  }),
  changing({
    name: "close_run",
    destructive: true,
    idempotent: true,
    title: "Close run",
    description: "Close a stopped run for good, so that it can never be resumed.",
    givenBy: "both",
    input: z.strictObject({ run_id: runId, reason }),
    output: oneRun,
    handle: (change, input) => {
      const run = closeRun(change, input.run_id);
      cancelTasks(change, run.id);
      return { run };
    },
  }),
  reading({
    name: "get_status",
    title: "Run status",
    description: "The newest run, or null before the first, how far its sourcing is, and its events: who changed what, why and when.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ run: runShape.nullable(), sourcing: sourcingShape.nullable(), events: z.array(eventShape) }),
    handle: (db) => {
      const run = latestRun(db);
      return { run, sourcing: run ? sourcingOf(db, run.id) : null, events: run ? eventsOf(db, { kind: "run", id: run.id }) : [] };
    },
  }),
  reading({
    name: "get_board",
    title: "The run's board",
    description: "The newest run as one picture: what each source gave, how many of the batch stand at each stage, who is working on which job and why a job waits.",
    givenBy: "both",
    input: z.strictObject({}),
    output: boardShape,
    handle: (db, _input, places, now) => ({ ...boardOf(db, jobsHeldByBoards(db, boardsOf(places), now.toISOString())), lastAgentCall: places.agent?.activity.lastCall?.toISOString() ?? null }),
  }),
  reading({
    name: "list_sources",
    title: "Sources",
    description: "Every source a run may read: whether it is on, switched off or paused after failing, when it was last read, how many postings it gave and what failed.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ sources: z.array(sourceStateShape), shares: z.array(shareShape) }),
    handle: (db, _input, places, now) => {
      const configured = configuredSources(places, now);
      const listed = listedBoards(places);
      return { sources: entries(configured).map((s) => sourceState(db, s, listed, configured.stops.get(s.system as Site))), shares: sharesOf(configured.search) };
    },
  }),
  changing({
    name: "set_source",
    destructive: false,
    idempotent: true,
    title: "Switch a source",
    description: "Switch a source on or off. A source that is off is not read; switching on also ends a pause and forgets the failures.",
    givenBy: "user",
    input: z.strictObject({ source: z.string().describe("The source, as list_sources names it."), on: z.boolean(), reason }),
    output: z.strictObject({ source: sourceStateShape }),
    before: (places, now) => ({ configured: configuredSources(places, now), listed: listedBoards(places) }),
    handle: (change, input, { configured, listed }) => {
      const source = entries(configured).find((s) => s.key === input.source);
      if (!source) throw new Refusal(`There is no source ${input.source}.`);
      switchSource(change, input.source, input.on);
      return { source: sourceState(change.db, source, listed, configured.stops.get(source.system as Site)) };
    },
  }),
  working({
    name: "preview_board",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Preview a company board",
    description: "Recognise the application system behind a career page or board address and read the board once. Nothing is saved.",
    givenBy: "user",
    input: z.strictObject({ url: boardAddress }),
    output: previewShape,
    start: (_change, input) => input.url,
    work: async (url, places) => previewBoard(places, await findBoard(url), new Date()),
    finish: (_change, _input, _started, preview) => preview,
  }),
  working({
    name: "add_board",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Add a company board",
    description: "List a company board, given by its address or its career page, so that runs read it. A board already listed is refused.",
    givenBy: "user",
    input: z.strictObject({ url: boardAddress, company: z.string().trim().min(1).max(200).optional().describe("The company's name, where the board gives only its own."), reason }),
    output: z.strictObject({ source: sourceStateShape }),
    start: (change, input) => ({ url: input.url, company: input.company, who: change.who }),
    work: async ({ url, company, who }, places) => {
      const key = addBoard(places, await findBoard(url), company, who);
      const source = configuredSources(places, new Date()).sources.find((s) => sourceKey(s) === key);
      return { source: source as NonNullable<typeof source>, listed: listedBoards(places) };
    },
    finish: (change, input, _started, { source, listed }) => {
      const key = sourceKey(source);
      appendEvent(change.db, { subject: { kind: "source", id: key }, kind: "board_added", who: change.who, reason: input.reason ?? "", change: { from: null, to: "listed" }, at: change.at });
      return { source: sourceState(change.db, entryOf(source), listed) };
    },
  }),
  working({
    name: "remove_board",
    destructive: true,
    idempotent: true,
    title: "Remove a company board",
    description: "Take a company board out of the settings. A board only the collected set has cannot be removed; switch it off instead.",
    givenBy: "user",
    input: z.strictObject({ source: z.string().describe("The source, as list_sources names it."), reason }),
    output: z.strictObject({ removed: z.string() }),
    start: (change, input) => ({ source: input.source, who: change.who }),
    work: async ({ source, who }, places) => removeBoard(places, source, who),
    finish: (change, input) => {
      forgetSource(change.db, input.source);
      appendEvent(change.db, { subject: { kind: "source", id: input.source }, kind: "board_removed", who: change.who, reason: input.reason ?? "", change: { from: "listed", to: "removed" }, at: change.at });
      return { removed: input.source };
    },
  }),
  reading({
    name: "list_searches",
    title: "Saved searches",
    description: "The searches saved per job portal: what an agent reads on each.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ searches: z.array(savedSearchShape) }),
    handle: (_db, _input, places) => ({ searches: withSettings(places.dataDir, savedSearches) }),
  }),
  working({
    name: "add_search",
    destructive: false,
    idempotent: true,
    title: "Save a search",
    description: "Save a search on a job portal, which runs then read. The same search is not saved twice.",
    givenBy: "user",
    input: z.strictObject({ site: z.enum(SITES), keywords: z.string().trim().min(1).max(200), location: z.string().trim().min(1).max(200).default("Deutschland"), reason }),
    output: z.strictObject({ search: savedSearchShape }),
    start: (change, input) => ({ search: { site: input.site, keywords: input.keywords, location: input.location }, who: change.who }),
    work: async ({ search, who }, places) => withSettings(places.dataDir, (settings) => addSearch(settings, search, who)),
    finish: (change, input, _started, search) => {
      onSearch(change, search.id, "search_added", input.reason, "saved");
      return { search };
    },
  }),
  working({
    name: "set_search",
    destructive: false,
    idempotent: true,
    title: "Switch a saved search",
    description: "Switch a saved search on or off.",
    givenBy: "user",
    input: z.strictObject({ search: searchName, on: z.boolean(), reason }),
    output: z.strictObject({ search: z.string(), on: z.boolean() }),
    start: (change, input) => ({ search: input.search, on: input.on, who: change.who }),
    work: async ({ search, on, who }, places) => withSettings(places.dataDir, (settings) => changeSearch(settings, search, on, who)),
    finish: (change, input) => {
      onSearch(change, input.search, "search_switched", input.reason, input.on ? "on" : "off");
      return { search: input.search, on: input.on };
    },
  }),
  working({
    name: "remove_search",
    destructive: true,
    idempotent: true,
    title: "Remove a saved search",
    description: "Remove a saved search.",
    givenBy: "user",
    input: z.strictObject({ search: searchName, reason }),
    output: z.strictObject({ removed: z.string() }),
    start: (change, input) => ({ search: input.search, who: change.who }),
    work: async ({ search, who }, places) => withSettings(places.dataDir, (settings) => changeSearch(settings, search, null, who)),
    finish: (change, input) => {
      onSearch(change, input.search, "search_removed", input.reason, "removed");
      return { removed: input.search };
    },
  }),
  working({
    name: "set_shares",
    destructive: false,
    idempotent: true,
    title: "Set shares and budgets",
    description: "Set the share of the batch each kind of source fills first and the most fresh postings a run takes from it, or take a country's shares.",
    givenBy: "user",
    input: z.strictObject({ ...sharesInput, reason }),
    output: z.strictObject({ shares: z.array(shareShape) }),
    start: (change, input, places) => ({ edit: sharesEdit(input), who: change.who, before: sharesOf(configuredSources(places, new Date(change.at)).search) }),
    work: async ({ edit, who }, places) => {
      const settings = Settings.open(places.dataDir);
      try {
        settings.apply(edit, who);
        return sharesOf(loadSearch(settings));
      } finally {
        settings.close();
      }
    },
    finish: (change, input, started, shares) => {
      const words = (rows: typeof shares) => rows.map((r) => `${r.kind} ${r.share}${r.budget === null ? "" : ` up to ${r.budget}`}`).join(", ");
      appendEvent(change.db, { subject: { kind: "source", id: "shares" }, kind: "shares_set", who: change.who, reason: input.reason ?? "", change: { from: words(started.before), to: words(shares) }, at: change.at });
      return { shares };
    },
  }),
  reading({
    name: "list_postings",
    title: "A run's postings",
    description: "Every posting a run sourced and what became of it: filtered, known to the ledger, merged, scored, selected or left out, with the reason and the score.",
    givenBy: "both",
    input: z.strictObject({ run_id: runId, outcome: z.enum(OUTCOMES).optional().describe("Only postings with this outcome.") }),
    output: z.strictObject({ postings: z.array(postingEntryShape) }),
    handle: (db, input) => {
      const run = input.run_id === undefined ? latestRun(db) : findRun(db, input.run_id);
      return { postings: run ? postingEntries(db, run.id, input.outcome) : [] };
    },
  }),
  changing({
    name: "import_ledger",
    destructive: false,
    idempotent: true,
    title: "Import into the ledger",
    description:
      "Take the history of earlier runs into the ledger, one entry per role. Safe to repeat. Reports the rows read and stored per store, and marks a store as replaced only when every row is stored.",
    givenBy: "both",
    input: z.strictObject({ reason }),
    output: z.strictObject({ sources: z.array(reportShape) }),
    before: (places): Reading[] => [readRunHistory(places.stateDb)],
    handle: (change, _input, readings) => ({ sources: importOldStores(change, readings) }),
  }),
  reading({
    name: "list_ledger",
    title: "List the ledger",
    description: "Every role the user has been in touch with, and where the import stands. With job_id, that entry and its events.",
    givenBy: "both",
    input: z.strictObject({ job_id: z.string().optional().describe("One entry, for example job-3.") }),
    output: z.strictObject({ jobs: z.array(jobShape), imports: z.array(importShape), events: z.array(eventShape) }),
    handle: (db, input) => {
      const jobs = input.job_id === undefined ? ledgerJobs(db) : [ledgerJob(db, input.job_id)];
      return { jobs, imports: imports(db), events: input.job_id === undefined ? [] : eventsOf(db, { kind: "job", id: input.job_id }) };
    },
  }),
  reading({
    name: "list_needs_you",
    title: "What needs you",
    description: "Every job that waits for the user: where it stopped and why.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ jobs: z.array(waitingShape) }),
    handle: (db) => ({ jobs: jobsWaiting(db) }),
  }),
  reading({
    name: "list_applications",
    title: "Applications",
    description: "Every application, made by the user or by Otium, with its status, contacts, notes, follow-up date and deadline, and why it is due when it is.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ applications: z.array(applicationShape) }),
    handle: (db, _input, places, now) => ({ applications: applications(db, remindersFor(places.dataDir, now)) }),
  }),
  changing({
    name: "update_application",
    destructive: false,
    idempotent: true,
    title: "Update an application",
    description: "Set what happened to an application after applying, and keep contacts, notes, a follow-up date and a deadline on it. Only what you give changes. Refused for a role that was never applied to.",
    givenBy: "both",
    input: z.strictObject({
      job_id: jobId,
      status: z.enum(APPLICATION_STATUSES.filter((s) => s !== "Submitted")).optional(),
      contacts: z.string().trim().max(2000).optional(),
      notes: z.string().trim().max(5000).optional(),
      follow_up: z.union([z.iso.date(), z.literal("")]).optional().describe("The day to follow up, as 2026-12-24; empty takes it away."),
      deadline: z.union([z.iso.date(), z.literal("")]).optional().describe("The day something is due, as 2026-12-24; empty takes it away."),
      reason,
    }),
    output: z.strictObject({ job: jobShape }),
    handle: (change, input) => ({
      job: updateApplication(change, input.job_id, { status: input.status, contacts: input.contacts, notes: input.notes, followUp: input.follow_up === undefined ? undefined : input.follow_up || null, deadline: input.deadline === undefined ? undefined : input.deadline || null }),
    }),
  }),
  changing({
    name: "read_replies",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Read the replies",
    description: "Ask the Otium service to read the mailbox for employer replies now; it also does so by itself. list_replies shows what came of it.",
    givenBy: "both",
    input: z.strictObject({ reason }),
    output: z.strictObject({ mail: mailShape }),
    handle: (change) => {
      askForMail(change);
      return { mail: mailState(change.db) };
    },
  }),
  reading({
    name: "list_replies",
    title: "Employer replies",
    description: "The replies read from the mailbox, which application each answers, those still to place, and when the mailbox was last read. No mail's text is kept; get_reply reads one from the mailbox.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ replies: z.array(replyShape), mail: mailShape }),
    handle: (db) => ({ replies: replies(db), mail: mailState(db) }),
  }),
  working({
    name: "get_reply",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Read a reply's mail",
    description: "The subject and text of one reply, read from the mailbox now (the core keeps no mail text), so a reply that could not be placed can be read and placed with settle_reply. The text is cut at 6000 characters.",
    givenBy: "both",
    input: z.strictObject({ reply_id: z.string().describe("The reply, as list_replies names it.") }),
    output: z.strictObject({ reply: replyShape, mail: z.strictObject({ subject: z.string(), text: z.string() }) }),
    start: (change, input) => replyToRead(change.db, input.reply_id),
    work: (started, places) => readReplyMail(places, started, new Date()),
    finish: (_change, _input, started, mail) => ({ reply: started.reply, mail }),
  }),
  changing({
    name: "settle_reply",
    destructive: false,
    idempotent: true,
    title: "Place a reply",
    description: "Say which application a reply that could not be placed answers, which moves its status as the mail reads; without job_id it answers none. get_reply shows the mail.",
    givenBy: "both",
    input: z.strictObject({ reply_id: z.string().describe("The reply, as list_replies names it."), job_id: jobId.optional(), reason }),
    output: z.strictObject({ reply: replyShape }),
    handle: (change, input) => ({ reply: settleReply(change, input.reply_id, input.job_id ?? null) }),
  }),
  changing({
    name: "add_application",
    destructive: false,
    idempotent: true,
    title: "Add an application",
    description: "Add an application the user made themselves, so that no run works on the role. Refused when the ledger already has it.",
    givenBy: "both",
    input: z.strictObject({
      company: z.string().trim().min(1).max(200),
      role: z.string().trim().min(1).max(200),
      url: z
        .string()
        .trim()
        .max(2000)
        .refine((u) => u === "" || /^https?:\/\//i.test(u), "a web address starting with http:// or https://")
        .default("")
        .describe("The posting, when there is one."),
      status: z.enum(APPLICATION_STATUSES.filter((s) => s !== "Submitted")).default("Applied"),
      reason,
    }),
    output: z.strictObject({ job: jobShape }),
    handle: (change, input) => ({ job: addByHand(change, input) }),
  }),
  reading({
    name: "get_job",
    title: "A job's record",
    description: "One job: its ledger entry, where it stands, every stage it passed with what that took in and produced, and its events.",
    givenBy: "both",
    input: z.strictObject({ job_id: jobId }),
    output: recordShape,
    handle: (db, input) => jobRecord(db, input.job_id),
  }),
  reading({
    name: "get_letter",
    title: "A job's cover letter",
    description: "The paragraphs of a job's cover letter.",
    givenBy: "both",
    input: z.strictObject({ job_id: jobId }),
    output: z.strictObject({ jobId: z.string(), paragraphs: z.array(paragraphShape) }),
    handle: (db, input, places) => letterOf(db, places, input.job_id),
  }),
  onJob("skip_job", "Skip a job", "Pass on a job. It is not worked on again.", { destructive: true, idempotent: true }, skipJob),
  onJob("retry_job", "Retry a job", "Send a retrying job on from the stage where it stopped.", { destructive: false, idempotent: true }, retryJob),
  onJob("hand_back_job", "Hand a job back", "Resume a job that was waiting for the user, once they have done their part: it goes on from the stage where it stopped. Refused for a job that failed the gate's checks. The reason is the note. To give a job to the user, an agent reports its task needs_you; it does not call this.", { destructive: false, idempotent: true }, handBackJob),
  changing({
    name: "drop_job",
    destructive: true,
    idempotent: true,
    title: "Drop a job",
    description:
      "End a job for a reason, which is required. With cause posting_closed the job is closed; with already_applied the ledger has the role as Applied.",
    givenBy: "both",
    input: z.strictObject({ job_id: jobId, reason: reason.unwrap().describe("Why, kept on the job and in the event log."), cause: z.enum(DROP_CAUSES).default("other") }),
    output: recordShape,
    handle: (change, input) => {
      dropJob(change, input.job_id, input.cause);
      return jobRecord(change.db, input.job_id);
    },
  }),
  changing({
    name: "import_facts",
    destructive: false,
    idempotent: true,
    title: "Import profile and stories",
    description: "Seed an empty database with the profile and every story card of the user data directory, as approved versions. Refused once any is kept; no file is changed and none is read again.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ added: z.array(z.strictObject({ path: z.string(), version: z.number().int() })) }),
    before: factPlaces,
    handle: (change, _input, { dataDir, env }) => importFacts(change, dataDir, env),
  }),
  reading({
    name: "list_facts",
    title: "Profile and stories",
    description: "The approved version of the profile and of every story card.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ facts: z.array(factShape) }),
    handle: (db) => ({ facts: listFacts(db) }),
  }),
  reading({
    name: "get_fact",
    title: "One fact",
    description: "One version of the profile or a story card, what it changed and every version before it. Only the user changes a fact; an agent proposes a sentence as a provisional item.",
    givenBy: "both",
    input: z.strictObject({ path: factPath, version: z.number().int().positive().optional() }),
    output: factDetailShape,
    handle: (db, input) => factOf(db, input.path, input.version),
  }),
  changing({
    name: "save_fact",
    destructive: false,
    idempotent: true,
    title: "Save a fact",
    description: "Approve a new text for the profile or a story card as its next version. The user's file is not written.",
    givenBy: "user",
    input: z.strictObject({ path: factPath, content: z.string().max(200_000), based_on: z.number().int().min(0).describe("The version the text was edited from; 0 for a new story card."), note: z.string().trim().max(200).optional() }),
    output: factDetailShape,
    handle: (change, input) => {
      saveFact(change, input.path, input.content, input.based_on, input.note ?? "");
      return factOf(change.db, input.path);
    },
  }),
  changing({
    name: "restore_fact",
    destructive: false,
    idempotent: false,
    title: "Restore a fact",
    description: "Approve an earlier version of the profile or a story card again, as a new version.",
    givenBy: "user",
    input: z.strictObject({ path: factPath, version: z.number().int().positive() }),
    output: factDetailShape,
    handle: (change, input) => {
      restoreFact(change, input.path, input.version);
      return factOf(change.db, input.path);
    },
  }),
  changing({
    name: "export_facts",
    destructive: false,
    idempotent: true,
    title: "Export profile and stories",
    description: "Write the approved versions into a folder, by default over the files in the user data directory. A file that is replaced is kept beside it.",
    givenBy: "user",
    input: z.strictObject({ folder: z.string().trim().min(1).max(1000).optional().describe("An absolute path; without one, the user data directory.") }),
    output: z.strictObject({ folder: z.string(), written: z.array(z.string()), backups: z.array(z.string()) }),
    before: factPlaces,
    handle: (change, input, { dataDir, env }) => exportFacts(change, dataDir, env, input.folder),
  }),
  working({
    name: "import_documents",
    destructive: false,
    idempotent: true,
    title: "Import documents",
    description: "Seed an empty database from a folder of PDFs, and the documents.json an export wrote beside them. Refused once documents are kept; nothing in the folder is read again afterwards.",
    givenBy: "user",
    input: z.strictObject({ folder: z.string().trim().min(1).max(1000).describe("An absolute path.") }),
    output: z.strictObject({ added: z.array(z.string()), skipped: z.array(z.strictObject({ file: z.string(), why: z.string() })) }),
    start: (change, input) => {
      if (hasDocuments(change.db)) throw new Refusal("Documents are kept already. An import fills an empty database; change them on the Documents page.");
      return input.folder;
    },
    work: (folder) => readForSeed(folder),
    finish: (change, _input, _started, read) => seedDocuments(change, read),
  }),
  reading({
    name: "list_documents",
    title: "Documents",
    description: "The settings of the user's documents (the names the employer sees, the order of the merged PDF) and every file kept with every version.",
    givenBy: "both",
    input: z.strictObject({}),
    output: documentListShape,
    handle: (db) => listDocuments(db),
  }),
  working({
    name: "upload_document",
    destructive: false,
    idempotent: false,
    title: "Upload a document",
    description: "Keep a PDF of at most 10 MB as the next version of a document: its content as base64, or the path of a file on this computer.",
    givenBy: "user",
    input: z.strictObject({ file: z.string().trim().min(1).max(200).optional(), content: z.string().max(15_000_000).optional(), path: z.string().trim().min(1).max(1000).optional() }),
    output: z.strictObject({ file: z.string(), version: z.number().int(), pages: z.number().int(), bytes: z.number().int() }),
    start: (_change, input) => incoming(input),
    work: async ({ file, content }) => ({ file, content, pages: await pagesOf(file, content) }),
    finish: (change, _input, _started, read) => addDocument(change, read.file, read.content, read.pages, "uploaded"),
  }),
  reading({
    name: "get_document",
    title: "Open a document",
    description: "One version of a kept document, as base64.",
    givenBy: "user",
    input: z.strictObject({ file: documentFile, version: z.number().int().positive().optional() }),
    output: z.strictObject({ file: z.string(), version: z.number().int(), content: z.string() }),
    handle: (db, input) => documentOf(db, input.file, input.version),
  }),
  changing({
    name: "restore_document",
    destructive: false,
    idempotent: true,
    title: "Restore a document",
    description: "Take an earlier version of a document into use again, as a new version.",
    givenBy: "user",
    input: z.strictObject({ file: documentFile, version: z.number().int().positive() }),
    output: z.strictObject({ file: z.string(), version: z.number().int(), pages: z.number().int(), bytes: z.number().int() }),
    handle: (change, input) => restoreDocument(change, input.file, input.version),
  }),
  changing({
    name: "set_document",
    destructive: false,
    idempotent: true,
    title: "Set a document",
    description: "Change how one of the user's PDFs is sent: the name the employer sees, the language of the applications that get it, the role types that get it. Only what is given changes.",
    givenBy: "user",
    input: z.strictObject({
      file: documentFile,
      name: z.string().trim().min(1).max(200).optional().describe("The file name the employer sees."),
      language: z.enum(["en", "de", "any"]).optional().describe("Only for applications in this language; any: for every application."),
      role_types: z.array(z.string()).optional().describe("Only for these role types; an empty list: for every job."),
    }),
    output: documentListShape,
    handle: (change, input) => {
      setDocument(change, input);
      return listDocuments(change.db);
    },
  }),
  changing({
    name: "set_built_names",
    destructive: false,
    idempotent: true,
    title: "Set the names of the built documents",
    description: "Change the name the employer sees the built CV, the built cover letter and the merged PDF as; a name per language as {en, de} is allowed.",
    givenBy: "user",
    input: z.strictObject({ cv: perLanguageShape.optional(), letter: perLanguageShape.optional(), merged: perLanguageShape.optional() }),
    output: documentListShape,
    handle: (change, input) => {
      setBuilt(change, input);
      return listDocuments(change.db);
    },
  }),
  changing({
    name: "set_document_order",
    destructive: false,
    idempotent: true,
    title: "Set the order of the merged PDF",
    description: "Order the documents the merged PDF holds: cv, letter and every file name, each once.",
    givenBy: "user",
    input: z.strictObject({ order: z.array(z.string()).min(1) }),
    output: documentListShape,
    handle: (change, input) => {
      setOrder(change, input.order);
      return listDocuments(change.db);
    },
  }),
  changing({
    name: "remove_document",
    destructive: true,
    idempotent: true,
    title: "Remove a document",
    description: "Stop sending a PDF with applications. Its versions stay in the history; uploading it again lists it again.",
    givenBy: "user",
    input: z.strictObject({ file: documentFile }),
    output: documentListShape,
    handle: (change, input) => {
      removeDocument(change, input.file);
      return listDocuments(change.db);
    },
  }),
  changing({
    name: "export_documents",
    destructive: false,
    idempotent: true,
    title: "Export documents",
    description: "Write the kept PDFs and their documents.json into a folder, a backup to seed another database from. A file that is replaced is kept beside it.",
    givenBy: "user",
    input: z.strictObject({ folder: z.string().trim().min(1).max(1000).optional().describe("An absolute path; without one, backup/documents in the user data directory.") }),
    output: z.strictObject({ folder: z.string(), written: z.array(z.string()), backups: z.array(z.string()) }),
    before: (places) => places.dataDir,
    handle: (change, input, dataDir) => exportDocuments(change, dataDir, input.folder),
  }),
  reading({
    name: "get_schedule",
    title: "Schedule",
    description: "The schedule that starts a harness headless to work a run: which harness, the days, the time, whether it is a dry run, and how the last start ended with its log.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ schedule: scheduleShape.nullable() }),
    handle: (_db, _input, places) => {
      const { dataDir, env } = factPlaces(places);
      return { schedule: readSchedule(dataDir, env) };
    },
  }),
  working({
    name: "show_tab",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Show the job's page in the agent's browser",
    description: "Bring the tab left for the user on a job to the front of the agent's own browser window, where its logins and half-filled form are; when it is not open there, open the job's posting in a new tab. Works with no agent running.",
    givenBy: "user",
    input: z.strictObject({ job_id: jobId }),
    output: shownShape,
    start: (change, input, places) => {
      const { env } = factPlaces(places);
      return showingOf(change.db, input.job_id, env["AUTOPILOT_BROWSER_UPSTREAM"], (posting) => {
        const site = siteOfUrl(posting, applyOrigins(env));
        return site && boardsHeld(boardsOf(places), change.at).stopped.includes(site) ? `${site} is left alone for now (a board stop is in force), so its posting is not opened in the agent's browser.` : null;
      });
    },
    work: (showing) => showTab(showing),
    finish: (_change, _input, _showing, shown: z.infer<typeof shownShape>) => shown,
  }),
  working({
    name: "start_agent",
    destructive: true,
    idempotent: false,
    openWorld: true,
    title: "Start an agent",
    description: "Start Claude Code or Codex headless, or Hermes through the launcher, to work the run now, the same way the schedule starts one. It starts at once and works in the background; open a run first, or let the agent open it. Refused while an agent was started inside the cooldown or asked for work inside the wake window, unless force is true.",
    givenBy: "user",
    input: z.strictObject({ harness: harnessId("run", ["hermes"]), dry_run: z.boolean().default(true), force: z.boolean().default(false) }),
    output: z.strictObject({ harness: z.string(), log: z.string() }),
    start: (change, input, places) => {
      if (input.harness !== "hermes") harnessFor(input.harness, "run", registry(places), ["hermes"]);
      const settings = agentSettings(places);
      const busy = input.force || !places.agent ? null : agentBusy(change.db, places.agent.activity, new Date(change.at), settings);
      if (busy) throw new Refusal(busy);
      return { harness: input.harness, dryRun: input.dry_run, env: settings.env };
    },
    work: async (started, places) => (await places.agent?.launch(started.harness, started.dryRun, started.env)) ?? null,
    finish: (change, input, _started, result) => {
      appendEvent(change.db, { subject: { kind: "harness", id: input.harness }, kind: "agent_started", who: change.who, reason: change.reason, change: { from: null, to: `${input.harness} ${input.dry_run ? "dry" : "live"}` }, at: change.at });
      return { harness: input.harness, log: result?.log ?? "" };
    },
  }),
  working({
    name: "set_schedule",
    destructive: false,
    idempotent: true,
    title: "Set the schedule",
    description: "Have launchd start a harness headless on the chosen days at a time to work a run, replacing an earlier schedule of this kind. Hermes's schedule (otium schedule) is separate and left alone. A dry run submits nothing and is the default.",
    givenBy: "user",
    input: z.strictObject({
      harness: harnessId("run"),
      days: z.array(z.enum(DAYS)).min(1),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time is HH:MM, this Mac's time."),
      dry_run: z.boolean().default(true),
    }),
    output: z.strictObject({ schedule: scheduleShape }),
    start: (_change, input, places) => {
      const { dataDir, env } = factPlaces(places);
      const harness = harnessFor(input.harness, "run", registry(places));
      return { harness, target: targetOf(harness, dataDir, env), days: input.days, time: input.time, dryRun: input.dry_run, was: readSchedule(dataDir, env) };
    },
    work: ({ harness, target, days, time, dryRun }) => setSchedule(harness, target, days, time, dryRun),
    finish: (change, _input, started, schedule: Schedule) => {
      appendEvent(change.db, { subject: { kind: "schedule", id: "core" }, kind: "schedule_set", who: change.who, reason: change.reason, change: { from: started.was ? describeSchedule(started.was) : null, to: describeSchedule(schedule) }, at: change.at });
      return { schedule };
    },
  }),
  working({
    name: "remove_schedule",
    destructive: true,
    idempotent: true,
    title: "Remove the schedule",
    description: "Unload and delete the schedule that starts a harness headless. Hermes's schedule (otium schedule) is separate and left alone.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ removed: scheduleShape }),
    start: (_change, _input, places) => factPlaces(places),
    work: ({ dataDir, env }) => removeSchedule(dataDir, env),
    finish: (change, _input, _started, was: Schedule) => {
      appendEvent(change.db, { subject: { kind: "schedule", id: "core" }, kind: "schedule_removed", who: change.who, reason: change.reason, change: { from: describeSchedule(was), to: "none" }, at: change.at });
      return { removed: was };
    },
  }),
  reading({
    name: "list_harnesses",
    title: "Agents",
    description: "Each harness (Claude Code, Codex, OpenCode, Hermes): whether it is on this computer, whether Otium's plugin is in it, when it last gave a command and any browser tool of its own.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({
      harnesses: z.array(z.strictObject({
        harness: z.string(),
        label: z.string(),
        capabilities: z.array(z.string()),
        found: z.boolean(),
        command: z.string().nullable(),
        installable: z.boolean(),
        installed: z.boolean(),
        lastRun: z.strictObject({ at: z.string(), kind: z.string(), who: z.string() }).nullable(),
        ownBrowsers: z.array(z.string()),
        note: z.string(),
      })),
    }),
    handle: (db, _input, places) => ({ harnesses: listHarnesses(db, places.dataDir, factPlaces(places).env, registry(places)) }),
  }),
  working({
    name: "check_harness",
    destructive: false,
    idempotent: true,
    title: "Check an agent's connection",
    description: "Ask Claude Code whether Otium's plugin connects to the service. Codex cannot be asked and says so.",
    givenBy: "user",
    input: z.strictObject({ harness: harnessId("plugin") }),
    output: z.strictObject({ harness: z.string(), connects: z.boolean().nullable(), said: z.string() }),
    start: (_change, input, places) => {
      const { dataDir, env } = factPlaces(places);
      const harness = harnessFor(input.harness, "plugin", registry(places));
      return { harness, target: targetOf(harness, dataDir, env) };
    },
    work: ({ harness, target }) => harnessConnects(harness, target),
    finish: (_change, input, _target, result) => ({ harness: input.harness, ...result }),
  }),
  ...(["install_plugin", "remove_plugin"] as const).map((name) =>
    working({
      name,
      title: name === "install_plugin" ? "Install a plugin" : "Remove a plugin",
      destructive: name === "remove_plugin",
      idempotent: true,
      description:
        name === "install_plugin"
          ? "Install Otium's skills and the service's address into Claude Code or Codex with the harness's own commands, or copy the skills for OpenCode and show the entry for its config, replacing an earlier install. The pipeline token is written nowhere."
          : "Take Otium's plugin out of Claude Code, Codex or OpenCode, and nothing else.",
      givenBy: "user",
      input: z.strictObject({ harness: harnessId("plugin").optional() }),
      output: z.strictObject({
        harness: z.string(),
        folder: z.string(),
        steps: z.array(z.string()),
        notes: z.array(z.string()),
        /** Every harness this put the plugin into (or took it out of); the fields above are the first one's, with all steps and notes. */
        installed: z.array(z.string()),
        /** The harnesses with a plugin that were left out, and why: only when none was named. */
        skipped: z.array(z.strictObject({ harness: z.string(), why: z.string() })),
      }),
      start: (change, input, places) => {
        const { dataDir, env } = factPlaces(places);
        const known = registry(places);
        if (input.harness !== undefined) {
          const harness = harnessFor(input.harness, "plugin", known);
          return { jobs: [{ harness, target: targetOf(harness, dataDir, env), keepSkills: skillsStillUsed(change.db, harness.id, env, dataDir, known) }], skipped: [] };
        }
        if (name === "remove_plugin") throw new Refusal(`Name the harness to remove the plugin from: ${idsWith("plugin", known).join(", ")}.`);
        const jobs: { harness: HarnessDefinition; target: Target; keepSkills: boolean }[] = [];
        const skipped: { harness: string; why: string }[] = [];
        for (const harness of known.filter((h) => h.plugin)) {
          try {
            jobs.push({ harness, target: targetOf(harness, dataDir, env), keepSkills: false });
          } catch (error) {
            if (!(error instanceof Refusal)) throw error;
            skipped.push({ harness: harness.id, why: error.message });
          }
        }
        if (jobs.length === 0) throw new Refusal(`No harness with a plugin is on this computer. ${skipped.map((s) => s.why).join(" ")}`);
        return { jobs, skipped };
      },
      work: async ({ jobs }) => {
        const done: Installed[] = [];
        for (const { harness, target, keepSkills } of jobs) {
          const plugin = harness.plugin as NonNullable<HarnessDefinition["plugin"]>;
          done.push(await (name === "install_plugin" ? plugin.install(target) : plugin.remove(target, keepSkills)));
        }
        return done;
      },
      finish: (change, _input, started, done: Installed[]) => {
        for (const result of done) {
          appendEvent(change.db, { subject: { kind: "harness", id: result.harness }, kind: name === "install_plugin" ? "plugin_installed" : "plugin_removed", who: change.who, reason: change.reason, change: { from: null, to: result.folder }, at: change.at });
        }
        const first = done[0] as Installed;
        return { harness: first.harness, folder: first.folder, steps: done.flatMap((d) => d.steps), notes: done.flatMap((d) => d.notes), installed: done.map((d) => d.harness), skipped: started.skipped };
      },
    }),
  ),
  working({
    name: "export_data",
    destructive: false,
    idempotent: false,
    title: "Export everything",
    description: "Write every ledger entry and event to a folder as JSON and CSV files. The folder must be new or empty; without one, a new folder under exports in the user data directory. No setting or secret is written.",
    givenBy: "both",
    input: z.strictObject({ folder: z.string().trim().min(1).max(1000).optional().describe("An absolute path.") }),
    output: z.strictObject({ folder: z.string(), files: z.array(z.string()), ledger: z.number(), events: z.number() }),
    start: (change, input, places) => {
      const folder = input.folder ?? join(resolve(places.dataDir), "exports", change.at.replaceAll(":", "-"));
      checkFolder(folder);
      return { folder, tables: exportTables(change.db) };
    },
    work: async ({ folder, tables }) => {
      const files = writeExport(folder, tables);
      const [ledger, events] = tables.map((t) => t.rows.length) as [number, number];
      return { folder, files, ledger, events };
    },
    finish: (_change, _input, _started, result) => result,
  }),
  changing({
    name: "run_retention",
    destructive: true,
    idempotent: true,
    title: "Delete old artefacts",
    description: "Delete what retention says is due: what finished jobs left on the way now, and agent logs, unsent drafts and unselected postings after 15 days. Sent documents and proof of submission stay. The pipeline does this by itself too.",
    givenBy: "user",
    input: z.strictObject({ reason }),
    output: retentionShape,
    before: (places) => artefactFolders(places),
    handle: (change, _input, folders) => sweep(change, folders),
  }),
  ...TASK_COMMANDS,
];
