// The command list: the only place a command is defined. The agent tools, the dashboard's
// HTTP API and the CLI are generated from it, so a command added here appears on all of
// them with the same inputs and refusals. Owns names, schemas and who may give each; the
// work is in the module a handler calls.

import { artefactFolders, retentionShape, sweep } from "./retention.ts";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { loadPipelineConfig, SITES } from "../pacing/config.ts";
import { Settings } from "../settings/store.ts";

import { applyOrigins } from "../applying/runbook.ts";
import { siteOfUrl } from "../boards/sites.ts";
import { AUTOPILOT_COMMANDS } from "./autopilot-commands.ts";
import { isWorking } from "./autopilot-state.ts";
import { boardsOf, heldBack, jobsHeldByBoards } from "./boards.ts";
import { ANSWER_COMMANDS } from "./answer-commands.ts";
import { proofLevelIn } from "./attempts.ts";
import { answerAndHandBack } from "./job-questions.ts";
import { JOB_ACCOUNT_COMMANDS } from "./job-accounts.ts";
import { JOB_DOCUMENT_COMMANDS } from "./job-documents.ts";
import { changing, reading, working, type Command, type Hints, type Places } from "./command.ts";
import { agentBusy, agentSettings } from "./agent-wake.ts";
import { appendEvent, eventsAbout, eventShape, eventsOf } from "./events.ts";
import { BASE_CV_COMMANDS } from "../basecv/commands.ts";
import { PROFILE_COMMANDS } from "../profile/commands.ts";
import { READ_CV_COMMANDS } from "../profile/read-cv.ts";
import { keptProfile } from "../profile/store.ts";
import { backUp } from "./backup.ts";
import { checkFolder, exportTables, writeExport } from "./export.ts";
import { addDocument, documentListShape, documentOf, exportDocuments, hasDocuments, incoming, listDocuments, pagesOf, perLanguageShape, readForSeed, removeDocument, restoreDocument, seedDocuments, setBuilt, setDocument, setOrder } from "./documents.ts";
import { addByHand, applicationShape, applications, APPLICATION_STATUSES, updateApplication, importOldStores, importShape, imports, jobShape, ledgerJob, ledgerJobs, reportShape, type Name } from "./ledger.ts";
import { DAYS, readSchedule, removeSchedule, setSchedule, type Schedule } from "./schedule.ts";
import { harnessConnects, listHarnesses, skillsStillUsed } from "./harnesses.ts";
import { HARNESSES } from "../harnesses/index.ts";
import type { HarnessDefinition, Target } from "../harnesses/types.ts";
import { harnessFor, idsWith, targetOf, type Installed } from "./plugins.ts";
import { remindersFor } from "./reminders.ts";
import { askForMail, mailShape, mailState, readReplyMail, replies, replyShape, replyToRead, settleReply, unconfirmedConfig } from "./replies.ts";
import { appendHealth, healthShape, latestHealth, runHealth } from "./preflight/health.ts";
import { environmentOf } from "../settings/environment.ts";
import { modelUsage, usageShape } from "./model-usage.ts";
import { moduleShape, moduleStates } from "./modules.ts";
import { JOB_LIST_COMMANDS } from "../search/commands.ts";
import { foundJob, linkToApply } from "../search/find.ts";
import { madeCommands } from "../tailoring/commands.ts";
import { madeDocuments, madeFile } from "../tailoring/made.ts";
import type { GivenPosting } from "../tailoring/read-posting.ts";
import { applyCommands, type MadeSet } from "../applying/commands.ts";
import type { AskedPosting } from "../applying/asked.ts";
import { systemEvents } from "./system-events.ts";
import { readRunHistory, type Reading } from "./old-stores.ts";
import { Refusal } from "./refusal.ts";
import { addSourced, advance, DROP_CAUSES, dropJob, handBackJob, jobRecord, jobsWaiting, recordShape, retryJob, skipJob, waitingShape } from "./stages.ts";
import { shownShape, showingOf, showTab } from "./show-tab.ts";
import { addBoard, findBoard, listedBoards, previewBoard, previewShape, removeBoard } from "./own-boards.ts";
import { askedOf } from "../search/portals.ts";
import { searchOf } from "./search-of.ts";
import { entryOf, forgetSource, portalEntry, sourceState, sourceStateShape, switchSource } from "./source-state.ts";
import { sourceKey } from "./sources/list.ts";
import { foundBoards, removeFound } from "../search/companies.ts";
import { configuredSources, type Configured } from "../search/sources.ts";
import { SETUP_COMMANDS } from "./setup.ts";
import { TASK_COMMANDS } from "./task-commands.ts";
import { tracks, trackShape } from "./tracks.ts";
import type { Change } from "./change.ts";

const reason = z.string().trim().min(1).max(500).optional().describe("Why, kept in the event log.");
const boardAddress = z.string().trim().min(1).max(2000).describe("The address of a career page or of a board on an applicant tracking system.");


/** Everything the list of sources names: the portals first, then what the pipeline reads. */
const entries = (configured: Configured) => [...configured.portals.map(portalEntry), ...configured.sources.map(entryOf)];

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


const documentFile = z.string().trim().min(1).max(200).describe("The document's file name, as list_documents gives it.");

/** Where the user's facts and documents are, with the environment the settings give. */
function userPlaces(places: Places): { dataDir: string; env: Record<string, string | undefined> } {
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
  days: z.array(z.enum(DAYS)),
  time: z.string(),
  outdated: z.boolean(),
  wrapper: z.string(),
  lastStart: z.strictObject({ at: z.string(), ok: z.boolean(), exit: z.number().int(), log: z.string() }).nullable(),
});

/** A job of the job list as Tailor takes a posting. */
function postingOfFound(db: DatabaseSync, id: string, at: Date): GivenPosting | null {
  const found = foundJob(db, id, [], at);
  if (!found) return null;
  const { company, title, place, links } = found.job;
  return { company, title, text: found.text, ...(links[0] && { url: links[0].url }), ...(place && { place }) };
}

/**
 * A job of the job list as Apply takes one. The company's own page is applied at before any other,
 * and a job board only when nothing else lists the job: a board's applications are capped.
 */
function listedJob(db: DatabaseSync, id: string, at: Date): AskedPosting | null {
  const profile = keptProfile(db)?.profile;
  const found = foundJob(db, id, profile?.searches ?? [], at);
  if (!found) return null;
  const { company, title, place, links, kind, language } = found.job;
  const link = linkToApply(links);
  if (!found.open || !link) throw new Refusal(`${title} at ${company} is no longer open.`);
  // A job that fits one search is one the user is looking for, whatever the others say.
  const warnings = found.fits.some((f) => f.reason === null) ? [] : [...new Set(found.fits.flatMap((f) => (f.reason ? [f.reason] : [])))];
  return { url: link.url, source: link.source, company, title, text: found.text, kind, language, warnings, ...(place && { place }) };
}

/** Documents made for a posting as Apply takes them; refused until they are there. */
function madeSet(db: DatabaseSync, dataDir: string, id: string): MadeSet {
  const made = madeDocuments(db, dataDir, id);
  if (made.state !== "ready") throw new Refusal(`${id} is not ready: ${made.failure ?? "the documents are still being written"}.`);
  const cv = madeFile(db, dataDir, id, "cv.pdf");
  const letter = made.files.some((f) => f.file === "cover-letter.pdf") ? madeFile(db, dataDir, id, "cover-letter.pdf") : null;
  const html = join(dirname(cv), "cover-letter.html");
  const { company, title, url, read, job } = made;
  return { cv, letter, letterHtml: letter && existsSync(html) ? html : null, job, posting: url === "" ? null : { url, company, title, kind: read.kind, language: read.language, warnings: [], ...(read.place && { place: read.place }) } };
}

/** Puts a role the user asked for into the pipeline, past scoring and selection, which asking replaces. */
function enterAsked(change: Change, role: Name): string {
  const id = addSourced(change, role, { produced: { askedFor: true } });
  advance(change, id, "scored", { produced: { why: "asked for by hand, so not scored" } });
  advance(change, id, "selected", { produced: { why: "asked for by hand" } });
  return id;
}

const describeSchedule = (s: Schedule): string => `${s.days.join(",")} ${s.time}`;

export const COMMANDS: readonly Command[] = [
  ...ANSWER_COMMANDS,
  ...PROFILE_COMMANDS,
  ...READ_CV_COMMANDS,
  ...BASE_CV_COMMANDS,
  ...JOB_DOCUMENT_COMMANDS,
  ...madeCommands(postingOfFound),
  ...applyCommands({
    enter: enterAsked,
    listed: listedJob,
    made: madeSet,
    waiting: (db, places, at) => jobsHeldByBoards(db, boardsOf(places), at.toISOString()),
  }),
  ...JOB_ACCOUNT_COMMANDS,
  reading({
    name: "model_usage",
    title: "Model usage",
    description: "What the models were asked, summed per job, and for the time Otium worked in runs per run, and split by role: calls, failures, seconds and tokens where the backend said them (Claude Code does not). Give an id such as run-3 to see only its calls.",
    givenBy: "both",
    input: z.strictObject({ run: z.string().optional() }),
    output: z.strictObject({ runs: z.array(usageShape), jobs: z.array(usageShape) }),
    handle: (db, input) => modelUsage(db, input.run),
  }),
  reading({
    name: "health",
    title: "Health",
    description:
      "The latest result of every health check (browsers, mailbox, models, schedule), with what to do about each that is not ok, and the newest loop errors and service starts and stops. Reads only; check_health runs the checks anew.",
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
    description: "Run every health check now and record the results; health reads them back. No application is made while a required one fails.",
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
    name: "modules",
    title: "What each module lacks",
    description: "Search, Tailor and Apply, each usable alone: whether it is ready and what is missing, with what to do about it. A dependency outside Otium is reported as check_health last saw it.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ modules: z.array(moduleShape) }),
    handle: (db, _input, places) => ({ modules: moduleStates(db, places) }),
  }),
  reading({
    name: "list_sources",
    title: "Sources",
    description: "Every source Otium may read: whether it is on, switched off or paused and why, when it was last read and is read next, how many postings it gave, what failed, and which job added a company to the list.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ sources: z.array(sourceStateShape) }),
    handle: (db, _input, places, now) => {
      const configured = configuredSources(db, places, now);
      // An agent opens a portal by itself only for Autopilot, so without it no time is promised.
      const byItself = isWorking(db);
      return { sources: entries(configured).map((s) => sourceState(db, s, configured)).map((s) => (s.kind === "portal" && !byItself ? { ...s, nextReadAt: null } : s)) };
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
    before: (places, now, db) => configuredSources(db, places, now),
    handle: (change, input, configured) => {
      const source = entries(configured).find((s) => s.key === input.source);
      if (!source) throw new Refusal(`There is no source ${input.source}.`);
      switchSource(change, input.source, input.on);
      return { source: sourceState(change.db, source, configured) };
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
    finish: (change, _input, _started, preview) => ({ ...preview, listed: preview.listed || foundBoards(change.db).some((b) => sourceKey(b) === preview.source) }),
  }),
  working({
    name: "add_board",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Add a company board",
    description: "List a company board, given by its address or its career page, so that its jobs come into the list. A board already listed is refused.",
    givenBy: "user",
    input: z.strictObject({ url: boardAddress, company: z.string().trim().min(1).max(200).optional().describe("The company's name, where the board gives only its own."), reason }),
    output: z.strictObject({ source: sourceStateShape }),
    start: (change, input) => ({ db: change.db, url: input.url, company: input.company, who: change.who }),
    work: async ({ db, url, company, who }, places) => {
      const key = addBoard(places, await findBoard(url), company, who);
      const configured = configuredSources(db, places, new Date());
      const source = configured.sources.find((s) => sourceKey(s) === key);
      return { source: source as NonNullable<typeof source>, configured };
    },
    finish: (change, input, _started, { source, configured }) => {
      const key = sourceKey(source);
      // One that was on the list by itself is the user's from now on.
      removeFound(change.db, key);
      configured.foundBy.delete(key);
      appendEvent(change.db, { subject: { kind: "source", id: key }, kind: "board_added", who: change.who, reason: input.reason ?? "", change: { from: null, to: "listed" }, at: change.at });
      return { source: sourceState(change.db, entryOf(source), configured) };
    },
  }),
  working({
    name: "remove_board",
    destructive: true,
    idempotent: true,
    title: "Remove a company board",
    description: "Take a company board off the list; one that Otium added stays off.",
    givenBy: "user",
    input: z.strictObject({ source: z.string().describe("The source, as list_sources names it."), reason }),
    output: z.strictObject({ removed: z.string() }),
    start: (change, input) => ({ source: input.source, who: change.who, found: removeFound(change.db, input.source) }),
    work: async ({ source, who, found }, places) => {
      if (!found || listedBoards(places).has(source)) removeBoard(places, source, who);
    },
    finish: (change, input) => {
      forgetSource(change.db, input.source);
      appendEvent(change.db, { subject: { kind: "source", id: input.source }, kind: "board_removed", who: change.who, reason: input.reason ?? "", change: { from: "listed", to: "removed" }, at: change.at });
      return { removed: input.source };
    },
  }),
  reading({
    name: "list_searches",
    title: "What the sources are asked",
    description: "The queries of the enabled saved searches with where each looks, and for every portal that is read how many of its daily searches one reading takes. The searches are edited in the profile.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({
      queries: z.array(z.strictObject({ query: z.string(), location: z.string(), searches: z.array(z.string()) })),
      portals: z.array(z.strictObject({ site: z.enum(SITES), searches: z.number(), cap: z.number().nullable() })),
    }),
    handle: (_db, _input, places) => {
      const settings = Settings.open(places.dataDir);
      try {
        return askedOf(searchOf(settings, places.dataDir, "all"), loadPipelineConfig(settings));
      } finally {
        settings.close();
      }
    },
  }),
  changing({
    name: "import_ledger",
    destructive: false,
    idempotent: true,
    title: "Import into the ledger",
    description:
      "Take what the first versions of Otium kept into the ledger, one entry per role. Safe to repeat. Reports the rows read and stored per store, and marks a store as replaced only when every row is stored.",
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
    handle: (db, _input, places, now) => ({ applications: applications(db, remindersFor(places.dataDir, now), proofLevelIn(db)) }),
  }),
  reading({
    name: "track_applications",
    title: "How far each application got",
    description: "Every application and every job taken up for one: found, written, sent, arrived and answered, with when, where it stands, and what a form asks you. Arrived is said only with proof.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ applications: z.array(trackShape) }),
    handle: (db, _input, places, now) => ({ applications: tracks(db, remindersFor(places.dataDir, now), unconfirmedConfig(places).windowHours) }),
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
    work: (started, places) => readReplyMail(places, started),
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
    description: "Add an application the user made themselves, so that Autopilot leaves the role alone. Refused when the ledger already has it.",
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
  onJob("skip_job", "Skip a job", "Pass on a job. It is not worked on again.", { destructive: true, idempotent: true }, skipJob),
  onJob("retry_job", "Retry a job", "Send a retrying job on from the stage where it stopped.", { destructive: false, idempotent: true }, retryJob),
  onJob("hand_back_job", "Hand a job back", "Resume a job that was waiting for the user, once they have done their part: it goes on from the stage where it stopped. Refused for a job that failed the gate's checks. The reason is the note. To give a job to the user, an agent reports its task needs_you; it does not call this.", { destructive: false, idempotent: true }, handBackJob),
  changing({
    name: "answer_and_hand_back",
    destructive: false,
    idempotent: false,
    title: "Answer a form's questions",
    description:
      "Answer every question the form of a waiting job asked and hand the job back, in one step. An answer with keep goes into the answer bank for every form that asks it; else it holds for this job only. Refused for an empty answer, and while a question is left.",
    givenBy: "user",
    input: z.strictObject({
      job_id: z.string().describe("The job, for example job-3."),
      answers: z.array(z.strictObject({ question: z.string().min(1).describe("As track_applications gives it."), answer: z.string().max(5000), keep: z.boolean().describe("Use this answer whenever a form asks it.") })).min(1),
      reason: z.string().trim().min(1).max(500).optional().describe("A note for the agent, kept in the event log."),
    }),
    output: recordShape,
    handle: (change, input) => {
      answerAndHandBack(change, input.job_id, input.answers, input.reason);
      return jobRecord(change.db, input.job_id);
    },
  }),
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
      const { env } = userPlaces(places);
      return showingOf(change.db, input.job_id, env["AUTOPILOT_BROWSER_UPSTREAM"], (posting) => {
        const site = siteOfUrl(posting, applyOrigins(env));
        return site && heldBack(change.db, boardsOf(places), change.at).stopped.includes(site) ? `${site} is left alone for now (a board stop is in force), so its posting is not opened in the agent's browser.` : null;
      });
    },
    work: (showing) => showTab(showing),
    finish: (_change, _input, _showing, shown: z.infer<typeof shownShape>) => shown,
  }),
  reading({
    name: "list_events",
    title: "Events",
    description: "The newest events of one subject, oldest first: who changed what, why and when. A subject is a job (job-12), a source, or run-3 for what was done when Otium worked in runs.",
    givenBy: "both",
    input: z.strictObject({ subject: z.string().trim().min(1).max(500) }),
    output: z.strictObject({ events: z.array(eventShape) }),
    handle: (db, input) => ({ events: eventsAbout(db, input.subject, 500) }),
  }),
  reading({
    name: "get_schedule",
    title: "Schedule",
    description: "The schedule that starts Otium: the days, the time, and how the last start ended with its log.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ schedule: scheduleShape.nullable() }),
    handle: (_db, _input, places) => {
      const { dataDir, env } = userPlaces(places);
      return { schedule: readSchedule(dataDir, env) };
    },
  }),
  working({
    name: "set_schedule",
    destructive: false,
    idempotent: true,
    title: "Set the schedule",
    description: "Have the Mac start Otium on the chosen days at a time, replacing an earlier schedule. Once started, Otium reads what is due and, while Autopilot is on, applies.",
    givenBy: "user",
    input: z.strictObject({ days: z.array(z.enum(DAYS)).min(1), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time is HH:MM, this Mac's time.") }),
    output: z.strictObject({ schedule: scheduleShape }),
    start: (_change, input, places) => {
      const { dataDir, env } = userPlaces(places);
      return { ...input, dataDir, env, was: readSchedule(dataDir, env) };
    },
    work: ({ dataDir, env, days, time }) => setSchedule(dataDir, env, days, time),
    finish: (change, _input, started, schedule: Schedule) => {
      appendEvent(change.db, { subject: { kind: "schedule", id: "core" }, kind: "schedule_set", who: change.who, reason: change.reason, change: { from: started.was ? describeSchedule(started.was) : null, to: describeSchedule(schedule) }, at: change.at });
      return { schedule };
    },
  }),
  working({
    name: "start_agent",
    destructive: true,
    idempotent: false,
    openWorld: true,
    title: "Start an agent",
    description: "Start Claude Code or Codex headless, or Hermes through the launcher, to work the tasks that wait. It starts at once and works in the background; it does not switch Autopilot on. Refused while an agent was started inside the cooldown or asked for work inside the wake window, unless force is true.",
    givenBy: "user",
    input: z.strictObject({ harness: harnessId("run", ["hermes"]), force: z.boolean().default(false) }),
    output: z.strictObject({ harness: z.string(), log: z.string() }),
    start: (change, input, places) => {
      if (input.harness !== "hermes") harnessFor(input.harness, "run", registry(places), ["hermes"]);
      const settings = agentSettings(places);
      const busy = input.force || !places.agent ? null : agentBusy(change.db, places.agent.activity, new Date(change.at), settings);
      if (busy) throw new Refusal(busy);
      return { harness: input.harness, env: settings.env };
    },
    work: async (started, places) => (await places.agent?.launch(started.harness, started.env)) ?? null,
    finish: (change, input, _started, result) => {
      appendEvent(change.db, { subject: { kind: "harness", id: input.harness }, kind: "agent_started", who: change.who, reason: change.reason, change: { from: null, to: input.harness }, at: change.at });
      return { harness: input.harness, log: result?.log ?? "" };
    },
  }),
  working({
    name: "remove_schedule",
    destructive: true,
    idempotent: true,
    title: "Remove the schedule",
    description: "Unload and delete the schedule that starts Otium, and the old nightly job if there is one.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ removed: scheduleShape.nullable() }),
    start: (_change, _input, places) => userPlaces(places),
    work: ({ dataDir, env }) => removeSchedule(dataDir, env),
    finish: (change, _input, _started, was: Schedule | null) => {
      appendEvent(change.db, { subject: { kind: "schedule", id: "core" }, kind: "schedule_removed", who: change.who, reason: change.reason, change: { from: was ? describeSchedule(was) : "the old nightly job", to: "none" }, at: change.at });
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
    handle: (db, _input, places) => ({ harnesses: listHarnesses(db, places.dataDir, userPlaces(places).env, registry(places)) }),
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
      const { dataDir, env } = userPlaces(places);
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
        const { dataDir, env } = userPlaces(places);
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
  working({
    name: "back_up",
    destructive: false,
    idempotent: false,
    title: "Back up now",
    description: "Copy the whole database to a new file in the folder backup of the user data directory. It holds the profile, the applications, the documents and the settings; passwords and keys stay in the Keychain and are not in it.",
    givenBy: "user",
    input: z.strictObject({}),
    output: z.strictObject({ file: z.string(), bytes: z.number() }),
    start: (change, _input, places) => ({ dataDir: resolve(places.dataDir), at: change.at }),
    work: async ({ dataDir, at }) => backUp(dataDir, at),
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
  ...JOB_LIST_COMMANDS,
  ...AUTOPILOT_COMMANDS,
  ...SETUP_COMMANDS,
  ...TASK_COMMANDS,
];
