// Health: the checks of what every job of a run depends on outside Otium (browsers, the mailbox,
// the models, the schedule, runs left frozen), run when a run starts and on demand. Owns running
// them, recording each result as a `system_health` event and reading the latest back. It never
// opens a mail, prints a secret or fixes what it finds; preflight.ts keeps the checks of the
// user's own setup.

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import type { MailSource } from "../../accounts/mail.ts";
import { loadPipelineConfig } from "../../pacing/config.ts";
import { CV_SCRIPT } from "../work/tailor.ts";
import { Settings } from "../../settings/store.ts";
import { errorMessage } from "../../util/error.ts";
import { transaction } from "../db.ts";
import { appendEvent } from "../events.ts";
import { CUSTOM_HARNESS, toolsProblem } from "../../agents/models.ts";
import { harnessById } from "../../harnesses/index.ts";
import { locate } from "../../harnesses/locate.ts";
import { customHarness, modelChoice, type Role } from "../model-call.ts";
import type { ModelWatch } from "../model-watch.ts";
import { latestRun } from "../runs.ts";
import { environmentOf, type PreflightPlaces } from "./preflight.ts";

export const LEVELS = ["ok", "warn", "fail"] as const;
export type Level = (typeof LEVELS)[number];

export const healthShape = z.strictObject({
  name: z.string(),
  /** A required check that fails stops a run before any work is handed out. */
  required: z.boolean(),
  level: z.enum(LEVELS),
  detail: z.string(),
  /** What the user does about it; null when all is well. */
  fix: z.string().nullable(),
  at: z.string(),
});
export type Health = z.infer<typeof healthShape>;

export type HealthPlaces = PreflightPlaces & {
  /** The mailbox account mail is read from, where this process has one. */
  mail?: { source: MailSource | null } | undefined;
  /** The agent's model as the service watches it; absent, the endpoint is asked directly. */
  model?: ModelWatch | undefined;
};

type Env = Record<string, string | undefined>;
type Context = { db: DatabaseSync; places: HealthPlaces; env: Env; settings: Settings; now: Date };
type Result = { level: Level; detail: string };

interface HealthCheck {
  name: string;
  required: boolean;
  fix: string;
  run(c: Context): Promise<Result> | Result;
}

const ok = (detail: string): Result => ({ level: "ok", detail });
const warn = (detail: string): Result => ({ level: "warn", detail });
const fail = (detail: string): Result => ({ level: "fail", detail });

const hoursSetting = (env: Env, name: string, fallback: number): number => {
  const n = Number(env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Where Playwright keeps its browsers, as Playwright itself resolves it on this computer. */
function playwrightBrowsers(env: Env): string {
  const set = env["PLAYWRIGHT_BROWSERS_PATH"];
  const core = dirname(createRequire(import.meta.url).resolve("playwright-core/package.json"));
  if (set === "0") return join(core, ".local-browsers");
  if (set) return set;
  const home = env["HOME"] || homedir();
  return process.platform === "darwin" ? join(home, "Library", "Caches", "ms-playwright") : join(env["XDG_CACHE_HOME"] || join(home, ".cache"), "ms-playwright");
}

// The CV build prints its PDF with Playwright's headless shell; a missing one fails every job at
// the same step, so it is looked for where Playwright would, at the revision it was built for.
const cvBrowser: HealthCheck = {
  name: "cv browser",
  required: true,
  fix: "Run `npx playwright install chromium` in the Otium folder.",
  run({ env }) {
    // Another CV script (a test's fake) prints with nothing of Playwright's, so there is nothing to look for.
    if (env["AUTOPILOT_CV_SCRIPT"] && env["AUTOPILOT_CV_SCRIPT"] !== CV_SCRIPT) return ok("Another CV script is set; it does not print with Playwright's headless shell.");
    const core = dirname(createRequire(import.meta.url).resolve("playwright-core/package.json"));
    const manifest = createRequire(import.meta.url)(join(core, "browsers.json")) as { browsers: { name: string; revision: string }[] };
    const revision = manifest.browsers.find((b) => b.name === "chromium-headless-shell")?.revision;
    if (!revision) return fail("Playwright names no headless shell to look for.");
    const folder = join(playwrightBrowsers(env), `chromium_headless_shell-${revision}`);
    return existsSync(join(folder, "INSTALLATION_COMPLETE")) ? ok(`Headless shell ${revision} is installed.`) : fail(`Playwright's headless shell ${revision} is not installed (looked in ${folder}).`);
  },
};

const CHROME = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", join(homedir(), "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome")];

// The browser proxy drives the user's Chrome; without it no application can be filled in, but
// sourcing and tailoring still can, so it does not stop a run.
const proxyChrome: HealthCheck = {
  name: "proxy chrome",
  required: false,
  fix: "Install Google Chrome; the browser proxy opens it for the agent.",
  run({ env }) {
    const found = (env["AUTOPILOT_CHROME_APP"] ? [env["AUTOPILOT_CHROME_APP"]] : CHROME).find((p) => existsSync(p));
    return found ? ok("Google Chrome is installed.") : fail("Google Chrome is not installed.");
  },
};

/** Whether any mail reached `to` since `since`; it is listed, never opened. Throws when the mailbox cannot be read. */
async function anyMailSince(source: MailSource, to: string, since: Date, until: Date): Promise<boolean> {
  let seen = false;
  await source.find({
    to,
    since,
    until,
    from: () => true,
    // Every mail is skipped, so no body is fetched; that one was offered is all this needs.
    skip: () => {
      seen = true;
      return true;
    },
  });
  return seen;
}

// Account verification mail reaches the account address or the reserve; a mailbox that cannot be
// read fails every new account. A quiet one only warns: nobody may have written.
const mailbox: HealthCheck = {
  name: "mailbox",
  required: true,
  fix: "Check the mailbox settings (Settings, Mailbox) and that the Mailflare key may read both addresses.",
  async run({ places, env, settings, now }) {
    const { address, reserve } = loadPipelineConfig(settings).accounts;
    const addresses = [address, reserve].filter((a): a is string => typeof a === "string" && a.includes("@"));
    if (addresses.length === 0) return ok("No portal account address is set, so no account mail is waited for.");
    const source = places.mail?.source;
    if (!source) return warn("A portal account address is set but no mailbox is configured, so verification mail cannot be read.");
    const hours = hoursSetting(env, "AUTOPILOT_HEALTH_MAIL_QUIET_HOURS", 168);
    const since = new Date(now.getTime() - hours * 3_600_000);
    const quiet: string[] = [];
    for (const [i, to] of addresses.entries()) {
      const label = i === 0 ? "the account address" : "the reserve address";
      try {
        if (!(await anyMailSince(source, to, since, now))) quiet.push(label);
      } catch (error) {
        return fail(`The mailbox could not be read for ${label}: ${errorMessage(error)}`);
      }
    }
    if (quiet.length > 0) return warn(`No mail reached ${quiet.join(" or ")} in the last ${hours} hours.`);
    return ok(`The mailbox answers for ${addresses.length === 1 ? "the account address" : "both addresses"}.`);
  },
};

/** Whether an OpenAI-style endpoint answers at all; any HTTP answer counts, as the key is not sent. */
async function endpointAnswers(api: string): Promise<Result> {
  if (!api) return fail("No model endpoint is set.");
  try {
    const response = await fetch(`${api.replace(/\/+$/, "")}/models`, { signal: AbortSignal.timeout(5000) });
    await response.body?.cancel();
    return response.status < 500 ? ok(`The endpoint answers (HTTP ${response.status}).`) : fail(`The endpoint answers with HTTP ${response.status}.`);
  } catch (error) {
    const e = error as { name?: string; cause?: { code?: string }; message?: string };
    return fail(e.name === "TimeoutError" ? "The endpoint gave no answer within 5 seconds." : `The endpoint could not be reached: ${e.cause?.code ?? e.message}.`);
  }
}

// A role whose backend is not there stops the work that needs it: every job is written by the
// writer and checked by the judge, so those stop a run; the mail reader only reads confirmations.
const roleModel = (role: Role, name: string, required: boolean, label: string): HealthCheck => ({
  name,
  required,
  fix: `Install the harness or change Settings, Model, ${label}.`,
  async run({ env, settings }) {
    const { provider } = modelChoice(settings, role);
    if (provider === "lisa" || provider === "local") return endpointAnswers(String(settings.get(provider === "local" ? "models.local_api" : "model.api")));
    const harness = provider === CUSTOM_HARNESS ? customHarness(settings) : harnessById(provider);
    if (!harness?.prompt) return fail(provider === CUSTOM_HARNESS ? "The custom harness has no command yet." : `No harness called ${provider} can answer a prompt.`);
    const unallowed = toolsProblem(provider, (key) => settings.get(key));
    if (unallowed) return fail(unallowed);
    const found = locate(harness, env);
    return "missing" in found ? fail(`${harness.label} is not found on this computer (looked for ${found.missing}). Install it, then try again.`) : ok(`${harness.label} is installed.`);
  },
});

const writerModel = roleModel("writer", "writer model", true, "Writer");
const judgeModel = roleModel("judge", "judge model", true, "Judge");
const mailModel = roleModel("mail", "mail reader model", false, "Mail reader");

// The agent's model going away pauses a running run rather than refusing one, so this only reports.
const agentModel: HealthCheck = {
  name: "agent model",
  required: false,
  fix: "Check that the model endpoint (Settings, Model) is up; a run pauses while it is away.",
  async run({ places, settings }) {
    const watch = places.model;
    if (!watch) return endpointAnswers(String(settings.get("model.api")));
    await Promise.race([watch.check().catch(() => undefined), new Promise((done) => setTimeout(done, 10_000).unref())]);
    const state = watch.state();
    if (state === "up") return ok("The agent's model answers through the model proxy.");
    return fail(state === "down" ? `The agent's model is unreachable: ${watch.error() ?? "no answer"}.` : "The agent's model gave no answer within 10 seconds.");
  },
};

/** The launchd jobs that start runs; two of them would start runs twice. */
const SCHEDULERS = [
  ["dev.otium.core-run.plist", "the core schedule"],
  ["dev.otium.nightly.plist", "the nightly start"],
] as const;

const scheduler: HealthCheck = {
  name: "scheduler",
  required: false,
  fix: "Keep one schedule: remove the core schedule with `otium remove_schedule`, or turn the nightly start off with `otium init`.",
  run({ env }) {
    const folder = env["AUTOPILOT_LAUNCH_AGENTS"] || join(env["HOME"] || homedir(), "Library", "LaunchAgents");
    const installed = SCHEDULERS.filter(([file]) => existsSync(join(folder, file))).map(([, name]) => name);
    if (installed.length > 1) return warn(`More than one schedule is installed: ${installed.join(" and ")}.`);
    return ok(installed.length === 1 ? `One schedule is installed: ${installed[0]}.` : "No schedule is installed; runs start by hand.");
  },
};

const FROZEN = ["checked_open", "staged", "applying"] as const;

const frozenRun: HealthCheck = {
  name: "stopped run",
  required: false,
  fix: "Resume or close the stopped run from the dashboard or with `otium resume_run` / `otium close_run`.",
  run({ db, env, now }) {
    const run = latestRun(db);
    if (run?.status !== "stopped") return ok("No run is stopped.");
    const hours = hoursSetting(env, "AUTOPILOT_HEALTH_STUCK_HOURS", 12);
    if (now.getTime() - Date.parse(run.updatedAt) < hours * 3_600_000) return ok(`${run.id} is stopped, for less than ${hours} hours.`);
    const marks = FROZEN.map(() => "?").join(", ");
    const jobs = (db.prepare(`SELECT number, state FROM core_jobs WHERE state IN (${marks}) ORDER BY number`).all(...FROZEN) as { number: number; state: string }[]).map((r) => `job-${r.number} (${r.state})`);
    if (jobs.length === 0) return ok(`${run.id} is stopped with no job left half done.`);
    return warn(`${run.id} has been stopped since ${run.updatedAt} with ${jobs.length} job${jobs.length === 1 ? "" : "s"} left half done: ${jobs.join(", ")}.`);
  },
};

const CHECKS: readonly HealthCheck[] = [cvBrowser, proxyChrome, mailbox, writerModel, judgeModel, mailModel, agentModel, scheduler, frozenRun];

/** Runs every check; a check that throws is reported as failed, never thrown. */
export async function runHealth(db: DatabaseSync, places: HealthPlaces, now: Date): Promise<Health[]> {
  const settings = Settings.open(places.dataDir);
  try {
    const c: Context = { db, places, env: environmentOf(places, settings), settings, now };
    const at = now.toISOString();
    return await Promise.all(
      CHECKS.map(async (check): Promise<Health> => {
        let result: Result;
        try {
          result = await check.run(c);
        } catch (error) {
          result = fail(errorMessage(error));
        }
        return { name: check.name, required: check.required, ...result, fix: result.level === "ok" ? null : check.fix, at };
      }),
    );
  } finally {
    settings.close();
  }
}

/** Appends one `system_health` event per result; call it inside the transaction that records them. */
export function appendHealth(db: DatabaseSync, results: Health[], who: string): void {
  for (const h of results) {
    appendEvent(db, { subject: { kind: "system", id: `health:${h.name}` }, kind: "system_health", who, reason: h.detail, change: { from: null, to: h.level }, at: h.at });
  }
}

/** Records the results in a transaction of their own, so that a refused run start keeps them. */
export function recordHealth(db: DatabaseSync, results: Health[], who: string): void {
  transaction(db, () => appendHealth(db, results, who));
}

/** The newest recorded result of every check, in the checks' order; a check never run is left out. */
export function latestHealth(db: DatabaseSync): Health[] {
  const rows = db
    .prepare("SELECT subject_id, reason, change, at FROM core_events WHERE id IN (SELECT MAX(id) FROM core_events WHERE subject_kind = 'system' AND kind = 'system_health' GROUP BY subject_id)")
    .all() as { subject_id: string; reason: string; change: string; at: string }[];
  const byName = new Map(rows.map((r) => [r.subject_id.slice("health:".length), r]));
  return CHECKS.flatMap((check) => {
    const row = byName.get(check.name);
    if (!row) return [];
    const level = z.enum(LEVELS).parse((JSON.parse(row.change) as { to: string }).to);
    return [{ name: check.name, required: check.required, level, detail: row.reason, fix: level === "ok" ? null : check.fix, at: row.at }];
  });
}

/** The required checks that failed, which stop a run. */
export const blocking = (results: Health[]): Health[] => results.filter((h) => h.required && h.level === "fail");
