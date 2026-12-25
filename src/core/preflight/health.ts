// Health: the checks of what every application depends on outside Otium (browsers, the mailbox,
// the models, the schedule), run while Autopilot looks for jobs and on demand. Owns running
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
import { CV_SCRIPT } from "../../tailoring/cv.ts";
import { Settings } from "../../settings/store.ts";
import { errorMessage } from "../../util/error.ts";
import { appendEvent } from "../events.ts";
import { CUSTOM_HARNESS } from "../../agents/models.ts";
import { harnessById } from "../../harnesses/index.ts";
import { modelChoice, roleProblem, type Role } from "../model-call.ts";
import type { ModelWatch } from "../places.ts";
import { hasOldJob, readSchedule } from "../schedule.ts";
import type { PreflightPlaces } from "./preflight.ts";
import { environmentOf } from "../../settings/environment.ts";
import { usesEndpoint } from "../agent-wake.ts";

export const LEVELS = ["ok", "warn", "fail"] as const;
export type Level = (typeof LEVELS)[number];

export const healthShape = z.strictObject({
  name: z.string(),
  /** Whether an application cannot be made while it fails. */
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
// searching and tailoring still work.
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
  fix: "Check the mailbox (Profile, Accounts and mail) and that the Mailflare key may read both addresses.",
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
// writer and checked by the judge, so those are required; the mail reader only reads confirmations.
const roleModel = (role: Role, name: string, required: boolean, where: string): HealthCheck => ({
  name,
  required,
  fix: `Install the harness or choose another under ${where}.`,
  async run({ env, settings }) {
    const { provider } = modelChoice(settings, role);
    if (provider === "lisa" || provider === "local") return endpointAnswers(String(settings.get(provider === "local" ? "models.local_api" : "model.api")));
    const problem = roleProblem(role, { settings, env });
    return problem ? fail(problem) : ok(`${provider === CUSTOM_HARNESS ? "The custom harness" : (harnessById(provider)?.label ?? provider)} is installed.`);
  },
});

const writerModel = roleModel("writer", "writer model", true, "CVs, Who writes and checks");
const judgeModel = roleModel("judge", "judge model", true, "CVs, Who writes and checks");
const mailModel = roleModel("mail", "mail reader model", false, "Profile, Accounts and mail");

// An application waits while the agent's model is away, so this only reports.
const agentModel: HealthCheck = {
  name: "agent model",
  required: false,
  fix: "Check that the model endpoint (Settings, The model your agent uses) is up; applications wait while it is away.",
  async run({ places, settings }) {
    const watch = places.model;
    const agent = String(settings.get("agent.start"));
    if (!usesEndpoint(agent)) return ok("The agent brings a model of its own.");
    if (!watch) return endpointAnswers(String(settings.get("model.api")));
    await Promise.race([watch.check().catch(() => undefined), new Promise((done) => setTimeout(done, 10_000).unref())]);
    const state = watch.state();
    if (state === "up") return ok("The agent's model answers through the model proxy.");
    return fail(state === "down" ? `The agent's model is unreachable: ${watch.error() ?? "no answer"}.` : "The agent's model gave no answer within 10 seconds.");
  },
};

const scheduler: HealthCheck = {
  name: "scheduler",
  required: false,
  fix: "Set the schedule again with `otium set_schedule`, or take it away with `otium remove_schedule`; both remove the old one.",
  run({ places, env }) {
    const schedule = readSchedule(places.dataDir, env);
    if (hasOldJob(env)) return warn("The old nightly job is still installed; it no longer does anything.");
    if (schedule?.outdated) return warn("The schedule starts an agent for a run, which Otium no longer has.");
    return ok(schedule ? "The schedule starts Otium." : "No schedule is set; Otium works while you have it running.");
  },
};

const CHECKS: readonly HealthCheck[] = [cvBrowser, proxyChrome, mailbox, writerModel, judgeModel, mailModel, agentModel, scheduler];

/** Runs every check, or only those named; a check that throws is reported as failed, never thrown. */
export async function runHealth(db: DatabaseSync, places: HealthPlaces, now: Date, only?: readonly string[]): Promise<Health[]> {
  const settings = Settings.open(places.dataDir);
  try {
    const c: Context = { db, places, env: environmentOf(places, settings), settings, now };
    const at = now.toISOString();
    return await Promise.all(
      CHECKS.filter((check) => !only || only.includes(check.name)).map(async (check): Promise<Health> => {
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
