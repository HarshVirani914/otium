// A core with a job list, an approved base CV and stand-ins for the CV build, the writer, the
// browser and the agent, over a clock the test moves: what Autopilot needs to take a job from the
// list to its proof. Starts no run. Holds no test of its own.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { openCore, type Core, type CoreOptions, type Who } from "../src/core/core.ts";
import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { startMockSite } from "../src/mock-site/server.ts";
import type { SavedSearch } from "../src/profile/profile.ts";
import { keptProfile, saveProfile } from "../src/profile/store.ts";
import { takeFound, type FoundPosting } from "../src/search/job-list.ts";
import { baseWriter, seedApprovedBase } from "./approved-base.ts";
import { clickSubmit, confirmationOf, FAKE_CV, fakeBrowser, setSetting } from "./core-apply-kit.ts";
import { makeReady } from "./core-kit.ts";
import { FRONT_MATTER } from "./core-tasks-kit.ts";

/** A Monday, 9:00 in the user's time zone. */
export const MONDAY = "2026-11-16T08:00:00.000Z";
export const HOUR = 60;
export const DAY = 24 * HOUR;

/** Text whose must-haves the example user covers, so that it scores well; WEAK covers none. */
const STRONG = "We build machine learning products for customers in Germany.\nYour profile:\n- Experience with Python\n- Fluent English\nWe look forward to hearing from you and answer every application within two weeks.";
const WEAK = "We run warehouses.\nYour profile:\n- Kubernetes in production\n- Terraform\n- Java\n- Scala\nWe look forward to hearing from you and answer every application within two weeks.";

export interface Options {
  launchAgent?: CoreOptions["launchAgent"];
  model?: CoreOptions["model"];
  notify?: CoreOptions["notify"];
  /** False leaves no base CV approved. */
  base?: boolean;
  /** Settings changed before the core opens. */
  set?: Record<string, unknown>;
  /** Changes the database before the core opens it, for what no command can make any more. */
  seed?: (data: string) => void;
  /** Changes to the example's saved searches, by id. */
  searches?: Record<string, Partial<SavedSearch>>;
}

export async function autopilotKit(t: TestContext, options: Options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "otium-autopilot-"));
  const data = join(dir, "data");
  makeReady(data, true);
  let clock = Date.parse(MONDAY);
  const inDb = <T>(work: (db: ReturnType<typeof openCoreDatabase>) => T): T => {
    const db = openCoreDatabase(data);
    try {
      return transaction(db, () => work(db));
    } finally {
      db.close();
    }
  };
  inDb((db) => {
    const { profile, version } = keptProfile(db)!;
    const searches = profile.searches.map((s) => ({ ...s, ...options.searches?.[s.id] }));
    saveProfile({ db, who: "cli", reason: "the test's searches", at: MONDAY }, { ...profile, searches }, version);
  });
  if (options.base !== false) seedApprovedBase(data);
  for (const [key, value] of Object.entries({ "agent.start": "claude", ...options.set })) setSetting(data, key, value);
  const site = await startMockSite({ now: () => new Date(clock) });
  const browser = fakeBrowser();
  const env: Record<string, string> = {
    AUTOPILOT_DATA: data,
    AUTOPILOT_GREENHOUSE_BOARDS: `${site.url}/greenhouse`,
    AUTOPILOT_STAGING: join(dir, "staging"),
    AUTOPILOT_PROOF: join(dir, "proof"),
    AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64),
    AUTOPILOT_MODEL_PROXY: "127.0.0.1:0",
    AUTOPILOT_MODEL_API: "http://127.0.0.1:9/v1",
    AUTOPILOT_MODEL_MODELS: "test-model",
    AUTOPILOT_CV_SCRIPT: FAKE_CV,
    AUTOPILOT_CLAUDE_COMMAND: baseWriter(dir, data),
  };
  const open = (): Core =>
    openCore(data, () => new Date(clock), { env, stateDb: join(dir, "state.db"), boardSessions: join(dir, "board-sessions.json"), browser, launchAgent: options.launchAgent ?? (() => undefined), model: options.model, notify: options.notify });
  options.seed?.(data);
  let core = open();
  t.after(async () => {
    core.close();
    await site.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const give = (name: string, input: Record<string, unknown> = {}, who: Who = "cli"): Promise<any> => core.give(name, input, who);
  await give("save_answer", { question: "What is your notice period?", answer: "none" });

  let found = 0;
  const kit = {
    data,
    env,
    browser,
    give,
    get core() {
      return core;
    },
    agent: (name: string, input: Record<string, unknown> = {}): Promise<any> => give(name, input, "agent:a"),
    pass: (minutes: number) => void (clock += minutes * 60_000),
    reopen() {
      core.close();
      core = open();
    },
    inDb,
    /** Records that these portals were just seen signed in, as `otium login` does. */
    signIn(...sites: string[]): void {
      const checkedAt = new Date(clock).toISOString();
      writeFileSync(join(dir, "board-sessions.json"), JSON.stringify(Object.fromEntries(sites.map((site) => [site, { status: "logged-in", checkedAt }]))));
    },
    /** Puts jobs into the job list as a source's read does now; each is a role of its own unless the test names it. */
    find(...postings: (Partial<FoundPosting> & { weak?: boolean })[]): void {
      const at = new Date(clock).toISOString();
      const full = postings.map(({ weak, ...p }) => {
        const n = ++found;
        return { id: `p${n}`, source: "greenhouse", sourceId: String(n), board: `firm${n}`, company: `Firm ${n}`, title: "Machine Learning Engineer", location: "Berlin", description: weak ? WEAK : STRONG, postedAt: at, applyUrl: `https://job-boards.greenhouse.io/firm${n}/jobs/${n}`, contentHash: String(n), ...p } as FoundPosting;
      });
      inDb((db) => takeFound(db, { postings: full, complete: null }, at));
    },
    /** Lets the pipeline work until `until` holds. */
    async until<T>(until: () => Promise<T | null | undefined | false>, what: string): Promise<T> {
      const halt = core.orchestrate(20);
      try {
        for (const end = Date.now() + 20_000; Date.now() < end; await sleep(20)) {
          const got = await until();
          if (got) return got;
        }
        assert.fail(`never came: ${what}; ${JSON.stringify(await give("get_autopilot"))}`);
      } finally {
        await halt();
      }
    },
    /** Lets the pipeline work for a moment, for what must not happen. */
    async looks(ms = 400): Promise<void> {
      const halt = core.orchestrate(20);
      await sleep(ms);
      await halt();
    },
    state: (): Promise<any> => give("get_autopilot"),
    /** The titles and companies Autopilot has taken, in the order taken. */
    async taken(): Promise<string[]> {
      return (await give("get_autopilot")).jobs.map((j: any) => j.company).reverse();
    },
    /** The next task, or the next of a kind, once the pipeline has one. */
    task: (kind?: string): Promise<any> =>
      kit.until(async () => {
        const { task } = await kit.agent("next_task");
        if (!task || !kind || task.kind === kind) return task;
        // An agent has one task at a time, so what stands before the one asked for is worked.
        if (task.kind === "tailor") await kit.tailor(task);
        return null;
      }, `a ${kind ?? "next"} task`),
    async tailor(task: any): Promise<void> {
      const on = (command: string, input: Record<string, unknown> = {}) => kit.agent(command, { task_id: task.id, ...input });
      await on("record_job_posting", { front_matter: { ...FRONT_MATTER, role_type: "full-time", hours_per_week: 40, must_haves: ["Python experience"] } });
      await on("run_cv", { command: "fit" });
      await on("record_fit", { judgements: [], verdict: "apply", reason: "fits" });
      await on("build_application");
      await on("report_task", { outcome: "done" });
    },
    /** Works an apply task to the end; says whether it was sent. */
    async apply(task: any): Promise<boolean> {
      const on = (command: string, input: Record<string, unknown> = {}) => kit.agent(command, { task_id: task.id, ...input });
      browser.show(task.applyUrl);
      const { submit } = await on("ready_to_submit", { submit_ref: "e1" });
      if (submit) {
        clickSubmit(core, task.applyUrl);
        browser.show(confirmationOf(task.applyUrl));
        await on("record_submission");
      }
      await on("report_task", { outcome: "done" });
      return submit;
    },
    /** Plays the agent until no task has come for a while; returns the companies applied to or, in practice, rehearsed. */
    async work(quietMs = 700): Promise<string[]> {
      const done: string[] = [];
      const halt = core.orchestrate(20);
      try {
        for (let last = Date.now(); Date.now() - last < quietMs; ) {
          const { task } = await kit.agent("next_task");
          if (!task) {
            await sleep(20);
            continue;
          }
          if (task.kind === "tailor") await kit.tailor(task);
          else {
            await kit.apply(task);
            done.push(task.company);
          }
          last = Date.now();
        }
      } finally {
        await halt();
      }
      return done;
    },
    sent: async (): Promise<string[]> => (await give("list_ledger")).jobs.filter((j: any) => j.status === "Submitted").map((j: any) => j.company),
  };
  return kit;
}
export type AutopilotKit = Awaited<ReturnType<typeof autopilotKit>>;
