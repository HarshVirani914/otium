// Applying as a stage an agent works: what its task hands out, counting the pages, answering
// screening questions, the one clearance to click Submit, and the proof of a submission. Owns
// what an application records while it is filled in. It reads the runbooks, the answer bank,
// the staged documents and the open page; job moves, leases and the browser itself are not its
// business.

import { park } from "../stages.ts";
import { routeOf } from "../routes.ts";
import { boardsOf, stopBoard, useBoard, type Boards } from "../boards.ts";
import { WARNING_KINDS } from "../../pacing/config.ts";
import { checkEasyApplyReview, EASY_APPLY } from "../../applying/classify-page.ts";
import { loadPipelineConfig } from "../../pacing/config.ts";
import { accountCommands, type Accounts } from "./accounts.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { isDiversityQuestion, lookupAnswer, normalise } from "../../answers/bank.ts";
import { asksWhereFound, foundAt, WHERE_FOUND_RULE, whereFound } from "../../answers/where-found.ts";
import { CONTROLS, consentOf, isMotivationQuestion, isTicked, kindOf, type Control } from "../../answers/kinds.ts";
import { problemsOfWrittenText } from "./tailor.ts";
import { fieldNamed, PERSONAL_FIELDS, type PersonalField } from "../../profile/personal-fields.ts";
import { FORM_LANGS, personalField, ROLE_TYPES, type FormLang, type RoleType } from "../../answers/personal.ts";
import { answersFor } from "../../applying/questions.ts";
import { resolveValue, VALUE_SOURCES, type WrittenValue } from "../../answers/resolve.ts";
import type { Mail } from "../../accounts/mail.ts";
import { candidateMails, pickConfirmation, type Confirmed } from "../../replies/confirmation.ts";
import { pageProof } from "../../applying/proof.ts";
import { answerShape, attemptOf, keepAttempt, proofShape, type Answered, type Attempt, type Proof } from "../attempts.ts";
import { addressesOf, keepConfirmation, proofMails, trackSent } from "../replies.ts";
import type { Mailbox, PageBrowser } from "../places.ts";
import { capturePage, belongs, decodePng } from "../../applying/page.ts";
import { ApplyingError, applyOrigins, describeSuccess, GENERIC, loadRunbook, rewrite, type Runbook } from "../../applying/runbook.ts";
import { type DataPaths, userPaths } from "../../config/data-dir.ts";
import { readStaging } from "../../documents/stage-files.ts";
import { offWords } from "../../settings/parts.ts";
import { Settings } from "../../settings/store.ts";
import { errorMessage } from "../../util/error.ts";
import type { Places } from "../command.ts";
import { applicationDetailsOf } from "../../profile/facts.ts";
import { readProfile } from "../../profile/store.ts";
import { appendEvent, eventsOf } from "../events.ts";
import { ledgerJob, rivalsOf } from "../ledger.ts";
import { macSystem } from "../../cli/system.ts";
import { callModel, ModelCallError } from "../model-call.ts";
import { usageSink } from "../model-usage.ts";
import { environmentOf } from "../../settings/environment.ts";
import { Refusal } from "../refusal.ts";
import type { Change } from "../change.ts";
import { ASKED, AUTOPILOT, laneOf, postingOfJob } from "../lanes.ts";
import { autopilotOf, isWorking } from "../autopilot-state.ts";
import type { Task } from "../tasks.ts";
import type { AgentStage } from "./stage.ts";

interface Form {
  paths: DataPaths;
  runbooksDir: string;
  stagingDir: string;
  proofDir: string;
  origins: Partial<Record<string, string>>;
  browser: PageBrowser | null;
  accounts: Accounts;
  boards: Boards;
  mail: Mailbox | null;
  /** The addresses employer mail is read from, looked up when asked. */
  addresses: () => string[];
  /** Personal fields the user keeps for themself (pipeline.personal.withheld). */
  withheld: string[];
  judge: (prompt: string) => Promise<string>;
}

function formPlaces(places: Places): Form {
  const settings = Settings.open(places.dataDir);
  try {
    const env = environmentOf(places, settings);
    return {
      paths: userPaths(places.dataDir, env),
      runbooksDir: env["AUTOPILOT_RUNBOOKS"] || "runbooks",
      stagingDir: env["AUTOPILOT_STAGING"] || "runs/staging",
      proofDir: env["AUTOPILOT_PROOF"] || "runs/proof",
      origins: applyOrigins(env),
      browser: places.browser ?? null,
      boards: boardsOf(places),
      mail: places.mail ?? null,
      addresses: () => addressesOf(places),
      withheld: (settings.get("pipeline.personal.withheld") as string[]).flatMap((f) => fieldNamed(f) ?? []),
      judge: places.mail?.judge ?? ((prompt) => readByModel(places, prompt)),
      accounts: places.accounts
        ? { vault: places.accounts.vault, browser: places.browser ?? null, mail: places.accounts.mail?.source ?? null, mailFrom: places.accounts.mail?.senders ?? {}, addresses: ((a) => () => a)(loadPipelineConfig(settings).accounts) }
        : null,
    };
  } finally {
    settings.close();
  }
}

/** How long the model may take to read the mail. */
const JUDGE_TIMEOUT_MS = 120_000;

/** Asks the settings' mail reader; when it is away the call waits and retries, and never moves to another model. */
async function readByModel(places: Places, prompt: string): Promise<string> {
  const settings = Settings.open(places.dataDir);
  try {
    return await callModel("mail", prompt, { settings, env: environmentOf(places, settings), system: macSystem(), timeoutMs: JUDGE_TIMEOUT_MS, usage: usageSink(places.dataDir) });
  } finally {
    settings.close();
  }
}

function current(db: DatabaseSync, task: Task): Attempt {
  const attempt = attemptOf(db, task.jobId);
  // A clearance is the task's own: another task clears afresh before its click.
  return attempt.task === task.id ? attempt : { ...attempt, task: task.id, steps: [], formUrl: null, session: null, clearedAt: null, submitRef: null, clearedPage: null, clearedSession: null };
}

/** What the job's staging pass recorded. */
function staged(db: DatabaseSync, jobId: string): { system: string; folder: string } {
  const row = db.prepare("SELECT produced FROM core_job_passes WHERE number = ? AND stage = 'staged' ORDER BY id DESC LIMIT 1").get(Number(jobId.slice(4))) as { produced: string } | undefined;
  if (!row) throw new Refusal(`Job ${jobId} was never staged.`);
  return JSON.parse(row.produced) as { system: string; folder: string };
}

function target(db: DatabaseSync, task: Task, form: Form): { system: string; applyUrl: string; runbook: Runbook } {
  const { system } = staged(db, task.jobId);
  const runbook = loadRunbook(form.runbooksDir, system) ?? loadRunbook(form.runbooksDir, GENERIC);
  if (!runbook) throw new Refusal(`There is no runbook for ${system}, and no generic one.`);
  const { posting } = postingOfJob(db, task.jobId);
  return { system, applyUrl: rewrite(form.origins, runbook, posting.applyUrl), runbook };
}

const handed = z.strictObject({
  title: z.string(),
  company: z.string(),
  location: z.string(),
  system: z.string(),
  applyUrl: z.string(),
  runbook: z.record(z.string(), z.unknown()),
  /** The staged uploads, as the browser may pick them up. */
  documents: z.record(z.string(), z.unknown()),
  personal: z.array(z.strictObject({ field: z.string(), status: z.string(), value: z.string().nullable() })),
  dryRun: z.boolean(),
  /** When Submit was clicked in an earlier attempt: then never click it again. */
  submitClickedAt: z.string().nullable(),
  /** The page this application stood on when it last went to the user: its tab may still be open, and then it is the application to go on in. */
  openTab: z.strictObject({ url: z.string(), title: z.string() }).nullable(),
  /** What the user said when they last handed the job back; follow it for this job, within the runbook. */
  note: z.string().nullable(),
});

/** A profile or answer bank that cannot be read is a refusal with its words, not a failure of the service. */
function refusing<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw new Refusal(errorMessage(error));
  }
}

/** Whether the task stops before Submit: a practised one does, an application the user asked for never. */
const isDry = (db: DatabaseSync, jobId: string): boolean => autopilotOf(db).practice && laneOf(db, jobId) === AUTOPILOT;

function handBackNote(db: DatabaseSync, jobId: string): string | null {
  const note = eventsOf(db, { kind: "job", id: jobId }).findLast((e) => e.kind === "job_handed_back")?.reason;
  return note === undefined || note === "no reason given" ? null : note;
}

/** What tailoring kept about the application; empty for one it did not write. */
function frontMatterOf(db: DatabaseSync, jobId: string): Record<string, unknown> {
  const row = db.prepare("SELECT front_matter FROM core_applications WHERE job = ?").get(Number(jobId.slice(4))) as { front_matter: string | null } | undefined;
  return row?.front_matter ? (JSON.parse(row.front_matter) as Record<string, unknown>) : {};
}

/** The user's details for this job's form, with the start date its letter gave. */
function detailsOf(c: Change, task: Task, form: Form): Record<string, unknown> {
  const start = frontMatterOf(c.db, task.jobId)["start_date"];
  return refusing(() => applicationDetailsOf(readProfile(form.paths.dataDir), new Date(c.at), typeof start === "string" ? start : null));
}

function handOut(c: Change, task: Task, form: Form): z.infer<typeof handed> {
  const { posting } = postingOfJob(c.db, task.jobId);
  const { system, applyUrl, runbook } = target(c.db, task, form);
  const staging = readStaging({ stagingDir: form.stagingDir }, task.jobId);
  if (!staging) throw new Refusal(`The documents of job ${task.jobId} are not in the staging folder yet; ask again shortly.`);
  const fm = frontMatterOf(c.db, task.jobId);
  const language = fm["posting_language"] === "de" || fm["posting_language"] === "en" ? (fm["posting_language"] as FormLang) : undefined;
  const roleType = typeof fm["role_type"] === "string" ? (fm["role_type"] as RoleType) : undefined;
  const details = detailsOf(c, task, form);
  const personal = PERSONAL_FIELDS.map((field) => {
    // A form of address needs the form's language: when nobody told the posting's, the agent asks for the field with it.
    if (form.withheld.includes(field) || (field === "salutation" && !language)) return { field, status: "withheld", value: null };
    const v = personalField(details, { field, required: false, lang: language, roleType });
    return { field, status: v.status, value: v.value };
  });
  keepAttempt(c.db, task.jobId, { ...current(c.db, task), formUrl: applyUrl });
  return {
    title: posting.title,
    company: posting.company,
    location: posting.location,
    system,
    applyUrl,
    runbook: { ...runbook },
    documents: { ...staging },
    personal,
    dryRun: isDry(c.db, task.jobId),
    submitClickedAt: attemptOf(c.db, task.jobId).submitClickedAt,
    openTab: attemptOf(c.db, task.jobId).leftTab,
    note: handBackNote(c.db, task.jobId),
  };
}

function countStep(c: Change, task: Task, form: Form, url: string): { steps: number; stepCap: number; stop: boolean } {
  const { runbook } = target(c.db, task, form);
  const attempt = current(c.db, task);
  const steps = [...attempt.steps, url];
  keepAttempt(c.db, task.jobId, { ...attempt, steps });
  return { steps: steps.length, stepCap: runbook.stepCap, stop: steps.length > runbook.stepCap };
}

/** What handing out a personal field answers: its value, or why the job now waits for the user. */
type Handed = { field: string; status: "answered" | "unknown" | "withheld"; value: string | null; ref: string; needsYou: string | null };

/**
 * Hands out one personal field a form requires and records that it was given, by name and reason only:
 * the value never reaches an event. A field the profile lacks, or the user keeps for themself, parks the job.
 */
function handPersonalField(c: Change, task: Task, form: Form, input: { field: PersonalField; reason: string; lang?: FormLang | undefined; role_type?: RoleType | undefined }): Handed {
  const details = detailsOf(c, task, form);
  const found = refusing(() => personalField(details, { field: input.field, required: true, lang: input.lang, roleType: input.role_type }));
  const stop = (why: string): Handed => {
    park({ ...c, reason: why }, task.jobId, "needs_you", why);
    return { field: input.field, status: found.status === "answered" ? "withheld" : found.status, value: null, ref: found.ref, needsYou: why };
  };
  if (form.withheld.includes(input.field)) return stop(`The form requires ${input.field}, which you keep for yourself (pipeline.personal.withheld); enter it on the page yourself, then hand the job back.`);
  if (found.status !== "answered" || found.value === null) return stop(`Form requires ${input.field}; add it to your profile`);
  if (input.reason.includes(found.value)) throw new Refusal("The reason names the value itself; say only why the form needs the field.");
  appendEvent(c.db, { subject: { kind: "job", id: task.jobId }, kind: "personal_field_given", who: c.who, reason: input.reason, change: { from: null, to: input.field }, at: c.at });
  return { field: input.field, status: "answered", value: found.value, ref: found.ref, needsYou: null };
}

/** What recording a value answers: the record, and why the job now waits for the user when it does. */
type Recorded = Answered & { needsYou: string | null };

/** Sends the job to the user and says so to the agent, which stops: nothing is recorded for the value. */
function handToUser(c: Change, task: Task, value: WrittenValue, why: string): Recorded {
  park({ ...c, reason: why }, task.jobId, "needs_you", why);
  return { field: value.field, value: value.value, required: value.required, source: value.source, ref: "", confidence: 0, resolved: null, matchesResolved: null, needsYou: why };
}

/** Sends the job to the user with a question their answer settles; it is asked with what the page offers. */
function askUser(c: Change, task: Task, value: WrittenValue, options: string[] | undefined, why: string): Recorded {
  keepAttempt(c.db, task.jobId, withQuestions(current(c.db, task), [{ question: value.field, options }]));
  return handToUser(c, task, value, why);
}

/** The attempt with these questions among those nothing answered. */
function withQuestions(attempt: Attempt, asked: { question: string; options?: string[] | undefined }[]): Attempt {
  const options = Object.fromEntries(asked.flatMap((q) => (q.options?.length ? [[q.question, q.options]] : [])));
  return { ...attempt, unanswered: [...new Set([...attempt.unanswered, ...asked.map((q) => q.question)])], options: { ...attempt.options, ...options } };
}

const keepValue = (c: Change, task: Task, answered: Answered): Recorded => {
  const attempt = current(c.db, task);
  keepAttempt(c.db, task.jobId, { ...attempt, answers: [...attempt.answers.filter((a) => a.field !== answered.field), answered] });
  return { ...answered, needsYou: null };
};

/** A checkbox: processing of this application's data and the talent pool are ticked, marketing never, any other terms are the user's. */
function recordConsent(c: Change, task: Task, value: WrittenValue): Recorded {
  const kind = consentOf(value.field);
  const ticked = isTicked(value.value);
  if (kind === "other") return handToUser(c, task, value, `The form asks for a consent only you can give: “${value.field}”. Read its terms and tick it yourself, or leave the job.`);
  if (kind === "marketing" && ticked) throw new Refusal(`“${value.field}” is marketing: never tick it. Leave it unticked and record it as "not ticked".`);
  if (kind !== "marketing" && !ticked) throw new Refusal(`“${value.field}” is a consent this application needs (${kind === "processing" ? "data processing" : "the talent pool"}): tick it.`);
  return keepValue(c, task, { field: value.field, value: ticked ? "ticked" : "not ticked", required: value.required, source: "rule", ref: `consent:${kind}`, confidence: 1, resolved: null, matchesResolved: null });
}

/** The answer to where the user found the job, from where Otium found it; null for another question, for one the user answered themself in words the form takes, and when no option is true. */
function whereFoundAnswer(c: Change, task: Task, question: string, required: boolean, options: string[] | undefined): string | null {
  if (!asksWhereFound(question)) return null;
  const own = lookupAnswer(answersFor(c.db, task.jobId), question, required).answer;
  if (own !== null && (!options?.length || options.some((o) => normalise(o) === normalise(own)))) return null;
  return whereFound(question, foundAt(postingOfJob(c.db, task.jobId).posting.source), options);
}

/** Records one value written into the form; refused when its source does not back it, and the job goes to the user when only the user can answer. */
function recordValue(c: Change, task: Task, form: Form, value: WrittenValue, shown: { control: Control | undefined; options: string[] | undefined }): Recorded {
  if (isDiversityQuestion(value.field) && value.source !== "answers" && value.source !== "rule") {
    throw new Refusal(`"${value.field}" is a diversity question, which only the user's answer bank or the rule answers; when it is required and the bank has nothing, report the task needs_you.`);
  }
  // Before the kinds: as a group of tick boxes this question would pass for a consent.
  const found = whereFoundAnswer(c, task, value.field, value.required, shown.options);
  if (found !== null) {
    // An agent that did not pass the options may still have picked a true one.
    const fits = normalise(value.value) === normalise(found) || (!shown.options?.length && whereFoundAnswer(c, task, value.field, value.required, [value.value]) !== null);
    if (!fits) throw new Refusal(`“${value.field}” is answered by rule with where the job was found: write “${found}”, with source rule.`);
    return keepValue(c, task, { field: value.field, value: value.value, required: value.required, source: "rule", ref: WHERE_FOUND_RULE, confidence: 1, resolved: found, matchesResolved: normalise(value.value) === normalise(found) });
  }
  const kind = kindOf(value.field, value.value, shown.control, shown.options);
  if (kind === "consent") return recordConsent(c, task, value);
  const bank = answersFor(c.db, task.jobId);
  // Only the bank, the profile and the diversity rule may answer for the user; whatever else the value rests on, the kind rules apply.
  if (value.source === "written" || value.source === "story" || value.source === "document") {
    // The bank is tried first: a value it holds is recorded with its own source, as before.
    if (value.source === "written" && lookupAnswer(bank, value.field, value.required).status === "answered") refusing(() => resolveValue({ answers: bank, details: detailsOf(c, task, form) }, value));
    if (kind !== "free_text") return askUser(c, task, value, shown.options, `The form asks “${value.field}” (${kind.replace("_", "/")}), which only your profile or your answer bank may answer, and neither has it. Answer it, then hand the job back.`);
    if (!isMotivationQuestion(value.field)) return askUser(c, task, value, undefined, `The form asks “${value.field}” in free text, which is not a question about why you want the job. Answer it yourself, then hand the job back.`);
    const problems = problemsOfWrittenText(c.db, value.value);
    if (problems.length > 0) throw new Refusal(`The answer to “${value.field}” says what your profile and approved CVs do not back: ${problems.join("; ")}. Write it again without that, or report the task needs_you.`);
  }
  const resolved = refusing(() => resolveValue({ answers: bank, details: detailsOf(c, task, form) }, value));
  const matches = resolved.resolved === null ? null : normalise(resolved.resolved) === normalise(value.value);
  if (kind === "choice" && shown.options && value.source !== "written") {
    const listed = shown.options.some((o) => normalise(o) === normalise(value.value));
    if (!listed) throw new Refusal(`“${value.value}” is not one of the page's options (${shown.options.join(", ")}); pick the option that equals your answer.`);
  }
  return keepValue(c, task, {
    field: value.field,
    value: value.value,
    required: value.required,
    source: value.source,
    ref: resolved.ref,
    confidence: resolved.confidence,
    resolved: resolved.resolved,
    matchesResolved: matches,
  });
}

type Clearance = { submit: boolean; dryRun: boolean; clearedAt: string | null };

/** Refused when Submit may not be clicked at all; returns what the attempt holds. */
function mayClear(c: Change, task: Task, form: Form): Attempt {
  const { runbook } = target(c.db, task, form);
  const attempt = current(c.db, task);
  if (attempt.submitClickedAt) {
    throw new Refusal(`Submit was already clicked for job ${task.jobId} at ${attempt.submitClickedAt}; never click it again. Check whether the page is the confirmation (record_submission), or report the task needs_you.`);
  }
  if (!form.boards.pacing.parts.apply) throw new Refusal(`Not cleared: ${offWords("apply").what} Nothing is sent for job ${task.jobId}. Do not click Submit; leave the page as it is and stop.`);
  // Switching off takes the tasks back; this holds for one still held from before an update, whose agent may have been told it is a dry run.
  if (laneOf(c.db, task.jobId) === AUTOPILOT && !isWorking(c.db)) throw new Refusal(`Not cleared: Autopilot is off, so nothing is sent for job ${task.jobId}. Do not click Submit; leave the page and stop.`);
  if (attempt.steps.length > runbook.stepCap) throw new Refusal(`Job ${task.jobId} is past the step cap of ${runbook.stepCap}; report the task needs_you.`);
  return attempt;
}

/** Easy Apply: the review step must show the job's own CV, never one LinkedIn keeps from before. */
function startReview(c: Change, task: Task, form: Form) {
  mayClear(c, task, form);
  const { system, applyUrl } = target(c.db, task, form);
  return { review: system === EASY_APPLY, browser: form.browser, stagingDir: form.stagingDir, app: { jobId: task.jobId, applyUrl }, form };
}

async function review(started: ReturnType<typeof startReview> & { submitRef: string }): Promise<{ form: Form; submitRef: string }> {
  if (started.review) {
    await checkEasyApplyReview(started.browser, started.stagingDir, started.app).catch((error: unknown) => {
      if (error instanceof ApplyingError) throw new Refusal(error.message);
      throw error;
    });
  }
  return { form: started.form, submitRef: started.submitRef };
}

/**
 * Clears the job to submit by clicking the control `submitRef` names. Nothing counts as clicked
 * yet: the browser proxy records the click when it sends it (submitClick), so a crash between
 * clearance and click leaves a job that is safe to apply again.
 */
function clearToSubmit(c: Change, task: Task, form: Form, submitRef: string): Clearance {
  const attempt = mayClear(c, task, form);
  if (isDry(c.db, task.jobId)) {
    keepAttempt(c.db, task.jobId, { ...attempt, dryRun: AUTOPILOT });
    return { submit: false, dryRun: true, clearedAt: null };
  }
  const session = form.browser?.currentSession?.() ?? null;
  if (attempt.session !== null && session !== attempt.session) {
    throw new Refusal(`Not cleared: another agent used the browser since you did. Take a snapshot of the form of job ${task.jobId} and call ready_to_submit again with the ref it shows; if your browser session is a new one, open ${attempt.formUrl} first.`);
  }
  // An application made on a board counts against its cap and pacing once, at its first clearance.
  const site = routeOf(c.db, task.jobId)?.site;
  if (site && attempt.clearedAt === null) useBoard(form.boards, c.at, site, "apply");
  keepAttempt(c.db, task.jobId, { ...attempt, dryRun: null, clearedAt: c.at, submitRef, clearedPage: form.browser?.currentTab?.()?.url ?? null, clearedSession: session });
  return { submit: true, dryRun: false, clearedAt: c.at };
}

interface Proving {
  browser: PageBrowser;
  runbook: Runbook;
  applyUrl: string;
  folder: string;
  jobId: string;
  company: string;
  submitted: Date;
  now: Date;
  mail: Mailbox | null;
  addresses: string[];
  /** Mails that already prove an application, which are never opened again. */
  read: Set<string>;
  role: string;
  /** Titles of the other jobs at the same company applied to lately. */
  rivals: string[];
  judge: (prompt: string) => Promise<string>;
}


function startProof(c: Change, task: Task, form: Form): Proving {
  const { clearedAt, submitRef, submitClickedAt } = attemptOf(c.db, task.jobId);
  if (!clearedAt && !submitClickedAt) throw new Refusal(`Job ${task.jobId} was never cleared to submit; call ready_to_submit before clicking Submit.`);
  if (!submitClickedAt) throw new Refusal(`The click on Submit for job ${task.jobId} was never sent: click the Submit control ${submitRef} with browser_click, once, then call record_submission.`);
  if (!form.browser) throw new Refusal("The browser proxy is not configured (AUTOPILOT_BROWSER_UPSTREAM), so no proof can be taken.");
  const { runbook, applyUrl } = target(c.db, task, form);
  return {
    browser: form.browser,
    runbook,
    applyUrl,
    folder: resolve(form.proofDir, "core", laneOf(c.db, task.jobId) ?? ASKED, task.jobId),
    jobId: task.jobId,
    company: ledgerJob(c.db, task.jobId).company,
    submitted: new Date(submitClickedAt),
    now: new Date(c.at),
    mail: form.mail,
    addresses: form.mail ? form.addresses() : [],
    read: proofMails(c.db),
    role: ledgerJob(c.db, task.jobId).role,
    rivals: rivalsOf(c.db, task.jobId, submitClickedAt),
    judge: form.judge,
  };
}

/** The mail since the Submit click that confirms this application (strong proof); refused when none does. Its text stays out of the refusal. */
async function mailProof(p: Proving, page: string): Promise<Confirmed> {
  const none = `${page} is not ${p.runbook.system}'s confirmation (${describeSuccess(p.runbook)}), and no confirmation mail from the employer has arrived since Submit`;
  const give = "Mail can take a few minutes: wait about two and call record_submission again, for up to ten minutes. If the submission did not go through, or no mail comes, report the task needs_you with what the page shows.";
  const about = { company: p.company, role: p.role, applyUrl: p.applyUrl, senders: p.runbook.mailFrom, hosts: p.runbook.hosts, rivals: p.rivals };
  let mails: Mail[] = [];
  try {
    if (p.mail?.source && p.addresses.length > 0) mails = await candidateMails(p.mail.source, about, { addresses: p.addresses, since: p.submitted, until: p.now, skip: (id) => p.read.has(id) });
  } catch (error) {
    throw new Refusal(`The mailbox could not be read for a confirmation mail: ${errorMessage(error)}`);
  }
  let picked: Confirmed | null;
  try {
    picked = await pickConfirmation(mails, about, p.judge);
  } catch (error) {
    // Only the kind: a server may echo the request, which holds the mail this refusal must not carry.
    throw new Refusal(`The mail could not be read by a model (${error instanceof ModelCallError ? error.reason : "failed"}). Call record_submission again, or report the task needs_you.`);
  }
  if (!picked) throw new Refusal(`${none}. ${give}`);
  return picked;
}

/** Takes the proof through the agent's own browser session, since a model cannot reproduce a page or a screenshot byte for byte. */
async function takeProof(p: Proving): Promise<Proof> {
  try {
    const page = await capturePage(p.browser);
    const onSite = [page, ...page.frames].some((d) => belongs(p, p.runbook, URL.canParse(d.url) ? new URL(d.url).host.toLowerCase() : ""));
    if (!onSite) throw new Refusal(`The page open in the browser (${URL.canParse(page.url) ? new URL(page.url).host : page.url}) is not on job ${p.jobId}'s site; proof is taken only there.`);
    const shown = pageProof(p.runbook, page, { applyUrl: p.applyUrl, role: p.role });
    const mail = shown === null ? await mailProof(p, page.url) : null;
    const shot = await p.browser.callTool("browser_take_screenshot", { type: "png", fullPage: true }, { redact: false });
    if (shot.isError || !shot.images[0]) throw new Refusal("The browser gave no screenshot of the page.");
    const png = decodePng(shot.images[0]);
    mkdirSync(p.folder, { recursive: true });
    const screenshot = join(p.folder, "final.png");
    const html = join(p.folder, "confirmation.html");
    writeFileSync(screenshot, png);
    writeFileSync(html, page.html);
    const record = mail && { id: mail.mail.id, from: mail.mail.from, receivedAt: mail.mail.receivedAt };
    return shown
      ? { level: shown.level, by: shown.by, evidence: shown.evidence, url: shown.url, screenshot, page: html, mail: null }
      : { level: "strong", by: "mail", evidence: mail?.quote ?? "", url: page.url, screenshot, page: html, mail: record };
  } catch (error) {
    if (error instanceof ApplyingError) throw new Refusal(error.message);
    throw error;
  }
}

/** A sent application is written to the tracker with the move; a practised one ends where it started. */
function finish(c: Change, task: Task): { produced: Record<string, unknown>; back?: string } {
  const attempt = attemptOf(c.db, task.jobId);
  if (attempt.dryRun === AUTOPILOT && isDry(c.db, task.jobId)) return { produced: {}, back: "practice: stopped before Submit" };
  if (!attempt.proof) throw new Refusal(`Job ${task.jobId} is not applied yet: ${attempt.submitClickedAt ? "record_submission has recorded no proof" : "ready_to_submit has not cleared it"}.`);
  trackSent(c, task.jobId, attempt.proof);
  return { produced: { system: staged(c.db, task.jobId).system, submitClickedAt: attempt.submitClickedAt, proof: attempt.proof, answers: attempt.answers } };
}

const question = z.strictObject({
  question: z.string().min(1),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1)).max(80).optional().describe("What the page offers, for a question answered from a list."),
});

export const apply: AgentStage<Form> = {
  kind: "apply",
  takes: ["staged", "applying"],
  reaches: "applied",
  claimedAs: "applying",
  exclusive: true,
  how: "Apply it in the browser by its runbook: open_board_page before every page you open on a job board, count_step for every page, resolve_questions for screening questions, record_form_value for every value written, ready_to_submit right before the one click on Submit, then record_submission on the confirmation page. A company portal's sign-up or sign-in is yours (get_account, fill_password, account_outcome, get_verification). A closed posting is reported closed, and anything only the user can do (a CAPTCHA, a job board's login, a question nothing answers) needs_you.",
  handed,
  read: formPlaces,
  handOut,
  finish,
  idle: (db, jobId) => attemptOf(db, jobId).dryRun === AUTOPILOT && isDry(db, jobId),
  release: (db, jobId) => {
    const attempt = attemptOf(db, jobId);
    if (attempt.clearedAt !== null) keepAttempt(db, jobId, { ...attempt, clearedAt: null, submitRef: null, clearedPage: null, clearedSession: null });
  },
  waitsFor: "unconfirmed",
  mustAsk: (db, jobId) => {
    const at = attemptOf(db, jobId).submitClickedAt;
    return at ? `Submit was clicked at ${at}: check whether the application went through` : null;
  },
  commands: (kit) => [
    ...accountCommands(kit, (change, task, form) => {
      const { runbook, applyUrl } = target(change.db, task, form);
      return { accounts: form.accounts, job: { runbook, belongs: (host) => belongs({ applyUrl }, runbook, host) } };
    }),
    kit.quick(
      {
        name: "count_step",
        destructive: false,
        idempotent: false,
        title: "Count a page",
        description: "Count one page of the application. stop true means the runbook's step cap is exceeded: report the task needs_you.",
        input: { url: z.string().min(1) },
        output: z.strictObject({ steps: z.number().int(), stepCap: z.number().int(), stop: z.boolean() }),
      },
      (change, task, input, form) => countStep(change, task, form, input.url),
    ),
    kit.quick(
      {
        name: "resolve_questions",
        destructive: false,
        idempotent: true,
        title: "Answer screening questions",
        description: "Look up every screening question the form shows in the answer bank. Those it has no wording for come back in write, with the bank: answer them from the user's facts, and report needs_you only when a required one has nothing behind it. A required diversity question the bank lacks is the user's: needs_you.",
        input: { questions: z.array(question).min(1) },
        output: z.strictObject({
          answers: z.array(z.strictObject({ question: z.string(), required: z.boolean(), status: z.string(), answer: z.string().nullable(), source: z.string().nullable() })),
          write: z.array(z.string()),
          bank: z.array(z.strictObject({ id: z.string(), questions: z.array(z.string()), answer: z.string() })),
        }),
      },
      (change, task, input) => {
        const bank = answersFor(change.db, task.jobId);
        const answers = input.questions.map(({ question, required, options }) => {
          const where = whereFoundAnswer(change, task, question, required, options);
          if (where !== null) return { question, required, status: "answered", answer: where, source: "rule" };
          const found = lookupAnswer(bank, question, required);
          return { question, required, status: found.status, answer: found.answer, source: found.source };
        });
        const lacking = input.questions.filter((_, i) => answers[i]!.required && answers[i]!.status === "unknown");
        keepAttempt(change.db, task.jobId, withQuestions(current(change.db, task), lacking));
        const write = answers.filter((a) => a.status === "unknown" && !isDiversityQuestion(a.question)).map((a) => a.question);
        return { answers, write, bank: write.length === 0 ? [] : bank.map(({ id, questions, answer }) => ({ id, questions, answer })) };
      },
    ),
    kit.quick(
      {
        name: "get_personal_field",
        destructive: false,
        idempotent: true,
        title: "Get a personal field the form requires",
        description: "Only when the page requires a personal field that the task's personal list withholds (for example date_of_birth): ask for it here with the reason, as the page words it, and enter the value. The field and reason are recorded, never the value. needsYou set means the profile lacks the field, or you keep it for yourself: the job now waits for the user, stop.",
        input: { field: z.enum(PERSONAL_FIELDS), reason: z.string().trim().min(3).max(200), lang: z.enum(FORM_LANGS).optional(), role_type: z.enum(ROLE_TYPES).optional() },
        output: z.strictObject({ field: z.string(), status: z.enum(["answered", "unknown", "withheld"]), value: z.string().nullable(), ref: z.string(), needsYou: z.string().nullable() }),
      },
      (change, task, input, form) => handPersonalField(change, task, form, input),
    ),
    kit.quick(
      {
        name: "record_form_value",
        destructive: false,
        idempotent: true,
        title: "Record a form value",
        description: "Record every value you write into the form, with its source: answers (field is the question), profile (give profile_field), rule (an optional diversity question, or where the job was found, as resolve_questions answered it; for a group of tick boxes field is the question and value the option), document (give ref and confidence), written (your own words; give ref and confidence). Give control (what the page shows: text, textarea, select, radio, checkbox) and, for a list, options. The tool decides what you may write: yes/no, number, date and choice answers come only from the bank or the profile; free text only for a motivation question, checked like the letter; a checkbox is a consent (data processing and talent pool ticked, marketing never, other terms the user's; record a checkbox with source rule and value ticked or not ticked). needsYou set means the job now waits for the user: stop. A diversity question is only ever answers or rule.",
        input: {
          field: z.string().trim().min(1),
          value: z.string().min(1),
          required: z.boolean(),
          // "story" stays readable in old records; no new value can cite one.
          source: z.enum(VALUE_SOURCES).exclude(["story"]),
          profile_field: z.enum(PERSONAL_FIELDS).optional(),
          lang: z.enum(FORM_LANGS).optional(),
          role_type: z.enum(ROLE_TYPES).optional(),
          ref: z.string().min(1).optional(),
          confidence: z.number().min(0).max(1).optional(),
          control: z.enum(CONTROLS).optional(),
          options: z.array(z.string().min(1)).max(80).optional(),
        },
        output: answerShape.extend({ needsYou: z.string().nullable() }),
      },
      (change, task, { profile_field, role_type, control, options, ...input }, form) => recordValue(change, task, form, { ...input, profileField: profile_field, roleType: role_type }, { control, options }),
    ),
    kit.slow(
      {
        name: "ready_to_submit",
        destructive: true,
        idempotent: true,
        openWorld: true,
        title: "Clear to submit",
        description: "Call right before Submit, with submit_ref: the ref of the real Submit button in your latest snapshot. submit true: click that ref with browser_click now, once; until then every other action on the page is refused. If the page changed, call it again with the new ref. false: a dry run or practice; do not click, report the task done. On Easy Apply call it on the review step, which must show the job's own CV. An application on a job board counts against its cap and pacing here.",
        input: { submit_ref: z.string().trim().min(1).max(40) },
        output: z.strictObject({ submit: z.boolean(), dryRun: z.boolean(), clearedAt: z.string().nullable() }),
      },
      {
        start: (change, task, form, input) => ({ ...startReview(change, task, form), submitRef: input.submit_ref }),
        work: review,
        record: (change, task, done) => clearToSubmit(change, task, done.form, done.submitRef),
      },
    ),
    kit.quick(
      {
        name: "report_board_block",
        destructive: false,
        idempotent: true,
        title: "A job board blocked you",
        description: "For a CAPTCHA, security check, login prompt or unusual-activity notice on a job board while applying there: the board is left alone for 24 hours and the job goes to the user. Never solve it. The task is over.",
        input: { block: z.enum(WARNING_KINDS), detail: z.string().trim().min(1).max(500) },
        output: z.strictObject({ site: z.string() }),
      },
      (change, task, input, form) => {
        const site = routeOf(change.db, task.jobId)?.site;
        if (!site) throw new Refusal(`Job ${task.jobId} is not applied to on a job board; report the task needs_you.`);
        stopBoard(form.boards, change.at, site, input.block, input.detail);
        park({ ...change, reason: `${site} blocked the application: ${input.detail}` }, task.jobId, "needs_you", `${site} blocked the application: ${input.detail}`);
        return { site };
      },
    ),
    kit.slow(
      {
        name: "record_submission",
        destructive: false,
        idempotent: true,
        openWorld: true,
        title: "Record the submission",
        description: "On the page shown after Submit: the pipeline reads it and takes the proof when it is the system's confirmation. Otherwise it looks for the confirmation in the mail that arrived since Submit. Then report the task done.",
        input: {},
        output: proofShape,
      },
      {
        start: (change, task, form) => startProof(change, task, form),
        work: takeProof,
        record: (change, task, proof) => {
          keepAttempt(change.db, task.jobId, { ...attemptOf(change.db, task.jobId), proof });
          if (proof.mail) keepConfirmation(change.db, task.jobId, proof.mail);
          return proof;
        },
      },
    ),
  ],
};
