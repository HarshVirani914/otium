// The core behind one seam: open it over a user data directory, list its commands and
// give one. Owns checking who may give a command, checking its input and running it; every
// surface goes through here, so none can check differently.

import type { EasyApplyHold } from "../boards/guard.ts";
import { easyApplyHold } from "./easy-apply.ts";
import { submitClick, type SubmitPage } from "./submit-click.ts";
import { researchBudget, researchPage } from "./research.ts";
import { Settings } from "../settings/store.ts";
import type { Mailbox } from "./replies.ts";
import { z } from "zod";

import type { Vault } from "../accounts/vault.ts";
import type { PageBrowser } from "../applying/page.ts";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { heldTabs } from "./left-tabs.ts";
import type { HeldTab } from "./change.ts";
import type { Command } from "./command.ts";
import { COMMANDS } from "./commands.ts";
import { carryAnswers } from "./answers.ts";
import { openCoreDatabase, transaction } from "./db.ts";
import type { ModelWatch } from "./model-watch.ts";
import type { Notify } from "./notices.ts";
import { orchestrate } from "./orchestrator.ts";
import { recordService } from "./system-events.ts";
import type { HarnessDefinition } from "../harnesses/types.ts";
import type { AgentActivity, LaunchAgent } from "./agent-wake.ts";
import { LAUNCHER, startAgent } from "./schedule.ts";
import type { Who } from "./events.ts";
import { Refusal } from "./refusal.ts";
import { latestRun, type Run } from "./runs.ts";
import type { Change } from "./change.ts";
import { isWorking } from "./autopilot-state.ts";
import { atWork } from "./boards.ts";
import { heldOutsideRuns } from "./tasks.ts";
import { makingDocuments } from "../tailoring/made.ts";

export { Refusal } from "./refusal.ts";
export type { Who } from "./events.ts";
export type { ModelWatch } from "./model-watch.ts";
export type { CoreNotice, NoticeJob, Notify } from "./notices.ts";

export interface Described {
  name: string;
  title: string;
  description: string;
  changes: boolean;
  /** The four hints of the MCP tool annotations, under the protocol's names. */
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

export interface Core {
  /** The commands `who` may give, as every surface publishes them. */
  commands(who: Who): Described[];
  /** Carries out a command; rejects with Refusal when it is unknown, not theirs to give, wrongly asked or not possible now. */
  give(name: string, input: unknown, who: Who): Promise<Record<string, unknown>>;
  /** The newest run, or null before the first. */
  latestRun(): Run | null;
  /** Whether a CV asked for is waiting or being written. */
  makingDocuments(): boolean;
  /** Whether an application outside a run, Autopilot's or one asked for by hand, is under way and can go on now; one that only waits for a job board's cap cannot. */
  atWork(): boolean;
  /** Whether Otium has to stay up: Autopilot is on, or an application is under way. */
  staysUp(): boolean;
  /** Whether an agent holds a task outside a run. */
  heldOutsideRuns(): boolean;
  /** The Easy Apply an agent has in hand, for the browser guard; null otherwise. */
  easyApplyHold(): EasyApplyHold | null;
  /** The browser tabs left for the user, which the browser proxy keeps the agent from closing or leaving. */
  leftTabs(): HeldTab[];
  /** What the browser proxy asks before it passes an agent's call on: the refusal, or null. A cleared Submit click is recorded here, before it is sent. */
  submitClick(name: string, args: Record<string, unknown>, page: SubmitPage): string | null;
  /** Starts the orchestrator, which does the open run's work; the function returned halts it. One process only. */
  orchestrate(everyMs: number): () => Promise<void>;
  /** Records that the service started or stopped, and why. */
  recordService(kind: "service_started" | "service_stopped", reason: string): void;
  close(): void;
}

const may = (c: Command, who: Who): boolean => c.givenBy === "both" || c.givenBy === (who.startsWith("agent:") ? "agent" : "user");

const schema = (s: z.ZodType, io: "input" | "output"): Record<string, unknown> => z.toJSONSchema(s, { io });

export interface CoreOptions {
  /** The state database: the pacing counts, and the run history of older releases, which the ledger imports. */
  stateDb?: string;
  /** What preflight reads settings the store does not hold from; the process's own unless given. */
  env?: Record<string, string | undefined>;
  /** Where `otium login` stores the portals' sessions. */
  boardSessions?: string;
  /** The agent's browser session, which the proof of a submission is read from; only the service that proxies it has one. */
  browser?: PageBrowser | undefined;
  /** The mailbox replies are read from; only the service that has its password gives one. */
  mail?: Mailbox | undefined;
  /** The portals' passwords; only the service that has the vault's key gives them. */
  vault?: Vault | undefined;
  /** Whether the model answers; without it a run is never paused. */
  model?: ModelWatch | undefined;
  /** Where the user is told what happens while they are away; only the process that orchestrates gives one. */
  notify?: Notify | undefined;
  /** Starts the agent the user picked when work waits for one; the default starts the real harness, a test gives its own. */
  launchAgent?: LaunchAgent | undefined;
  /** The harnesses commands may name; the built-in ones unless a test gives its own. */
  harnesses?: readonly HarnessDefinition[] | undefined;
}

/** Waits briefly for a started agent: one that ends at once with an error did not start. */
async function launched(started: ReturnType<typeof startAgent>): Promise<{ log: string }> {
  const code = await Promise.race([started.exited, sleep(2000).then(() => null)]);
  if (code !== null && code !== 0) throw new Error(`${started.harness} ended at once with exit code ${code}; see ${started.log}`);
  return { log: started.log };
}

/** Opens the core over a user data directory; `now` is the clock events and runs are stamped with. */
export function openCore(dataDir: string, now: () => Date = () => new Date(), options: CoreOptions = {}): Core {
  const db = openCoreDatabase(dataDir);
  const activity: AgentActivity = { lastCall: null, since: now() };
  const launch: LaunchAgent = options.launchAgent ?? ((harness, mode, env) => launched(startAgent(harness, mode, dataDir, env, LAUNCHER, options.harnesses)));
  const places = {
    dataDir,
    stateDb: options.stateDb ?? "runs/state.db",
    env: options.env ?? process.env,
    sessionsPath: options.boardSessions ?? "runs/board-sessions.json",
    browser: options.browser,
    mail: options.mail,
    accounts: options.vault ? { vault: options.vault, mail: options.mail } : undefined,
    model: options.model,
    harnesses: options.harnesses,
    agent: { activity, launch },
  };
  carryAnswers(db, places.env["AUTOPILOT_ANSWERS"] || join(dataDir, "answers.yml"));
  return {
    commands: (who) =>
      COMMANDS.filter((c) => may(c, who)).map((c) => ({
        name: c.name,
        title: c.title,
        description: c.description,
        changes: c.changes,
        annotations: { readOnlyHint: !c.changes, destructiveHint: c.destructive, idempotentHint: c.idempotent, openWorldHint: c.openWorld ?? false },
        input: schema(c.input, "input"),
        output: schema(c.output, "output"),
      })),
    async give(name, input, who) {
      const command = COMMANDS.find((c) => c.name === name);
      if (!command) throw new Refusal(`There is no command ${name}.`);
      if (!may(command, who)) throw new Refusal(`${name} is not yours to give.`);
      if (who.startsWith("agent:")) activity.lastCall = now();
      const parsed = command.input.safeParse(input ?? {});
      if (!parsed.success) throw new Refusal(`${name}: ${parsed.error.issues.map(problem).join("; ")}`);
      const value = parsed.data as never;
      if (!command.changes) return command.output.parse(command.handle(db, value, places, now()));
      const why = (parsed.data as { reason?: string }).reason ?? "no reason given";
      const at = now();
      const change = (when: Date): Change => ({ db, who, reason: why, at: when.toISOString(), tab: () => places.browser?.currentTab?.() ?? null });
      if ("work" in command) {
        command.ready?.(places);
        const started = transaction(db, () => command.start(change(at), value, places)) as never;
        const result = (await command.work(started, places)) as never;
        return transaction(db, () => command.output.parse(command.finish(change(now()), value, started, result)));
      }
      const before = (await command.before?.(places, at, db)) as never;
      return transaction(db, () => command.output.parse(command.handle(change(at), value, before)));
    },
    latestRun: () => latestRun(db),
    makingDocuments: () => makingDocuments(db),
    atWork: () => atWork(db, places, now()),
    staysUp: () => isWorking(db) || atWork(db, places, now()),
    heldOutsideRuns: () => heldOutsideRuns(db),
    leftTabs: () => heldTabs(db),
    easyApplyHold: () => easyApplyHold(db, places.env["AUTOPILOT_STAGING"] || "runs/staging"),
    submitClick: (name, args, page) => {
      const settings = Settings.open(dataDir);
      let budget;
      try {
        budget = researchBudget(settings);
      } finally {
        settings.close();
      }
      const at = now().toISOString();
      return transaction(db, () => researchPage(db, name, args, budget, at) ?? submitClick(db, name, args, page, at));
    },
    orchestrate: (everyMs) => orchestrate(db, places, now, everyMs, options.model, options.mail, options.notify),
    recordService: (kind, reason) => recordService(db, kind, reason, now()),
    close: () => db.close(),
  };
}

function problem(issue: z.core.$ZodIssue): string {
  if (issue.code === "unrecognized_keys") return `unknown input: ${issue.keys.join(", ")}`;
  return issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message;
}
