// A core opened in process with Autopilot on, as many jobs taken as the test asks for, and a clock
// the test moves: for what a fixed server clock cannot show, such as a lease running out. Search
// reads a fixture board or a portal the test plays the agent for.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { parse, stringify } from "yaml";

import { openCore, type Core, type CoreOptions, type ModelWatch, type Who } from "../src/core/core.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import type { PageBrowser } from "../src/core/places.ts";
import { openSettings } from "../src/settings/open.ts";
import { baseWriter, seedApprovedBase } from "./approved-base.ts";
import { makeReady, MODEL_ENV, readyForAutopilot } from "./core-kit.ts";
import { NOW, PROFILE, SEARCH } from "./fixture-boards.ts";
import { FixtureServer } from "./fixture-server.ts";

/** A posting as an agent reads it, for the fake CV commands. */
export const FRONT_MATTER = {
  city: "Nuremberg",
  work_mode: "hybrid",
  role_type: "werkstudent",
  hours_per_week: 20,
  start: "asap",
  duration_months: null,
  german_required: "B2",
  english_required: "C1",
  posting_language: "en",
  must_haves: ["Python experience", "Works well in a team", "Kubernetes in production"],
  nice_to_haves: ["PyTorch"],
  responsibilities: ["Build ML pipelines"],
  screener: { who: "Tech lead", worries: ["Can they ship Python on day one?"] },
  contact: null,
};

export interface TaskKit {
  give(command: string, input?: Record<string, unknown>, who?: Who): Promise<Record<string, any>>;
  /** Starts the pipeline's own work; the function returned halts it. */
  orchestrate(): () => Promise<void>;
  /** Spoils the stored posting of a job, so that its task cannot be handed out; no command can. */
  breakPosting(jobId: string): void;
  /** What the browser guard is told of an Easy Apply in hand. */
  easyApplyHold(): ReturnType<Core["easyApplyHold"]>;
  /** Lets the pipeline work until as many jobs are taken as there are places, or nothing is left to take; returns how many were ever taken. */
  filled(): Promise<number>;
  /** Moves the clock on by this many minutes. */
  pass(minutes: number): void;
  /** Lets the pipeline work by itself until the job is in this state, and returns its record. */
  settle(jobId: string, state: string): Promise<Record<string, any>>;
  /** The environment the core reads, which a test may change. */
  env: Record<string, string>;
  data: string;
  /** The core now open. */
  readonly core: Core;
  /** Closes the core and opens another over the same directory. */
  reopen(): void;
}

export async function tailoringCore(t: TestContext, options: { /** False leaves no base CV approved. */ base?: boolean; /** The profile file the user's first import keeps; "" keeps the example's. */ profile?: string; /** False leaves the facts unimported. */ facts?: boolean; /** The daily number, and how many are worked at once; 2 unless given. */ batch?: number; /** The fixture board read; `scored` unless given. */ board?: string; /** Changes to the search file. */ search?: Record<string, unknown>; /** Everything but Submit. */ practice?: boolean; env?: Record<string, string>; browser?: PageBrowser; model?: ModelWatch; notify?: CoreOptions["notify"]; vault?: CoreOptions["vault"]; mail?: CoreOptions["mail"]; launchAgent?: CoreOptions["launchAgent"]; portal?: { site: "linkedin" | "xing"; postings: Record<string, unknown>[]; alsoRead?: { system: string; board: string }[] } } = {}): Promise<TaskKit> {
  const dir = mkdtempSync(join(tmpdir(), "otium-tasks-"));
  const data = join(dir, "data");
  makeReady(data, true, options.profile === "" ? undefined : (options.profile ?? PROFILE), options.facts !== false);
  const greenhouse = new FixtureServer();
  const search = join(dir, "search.yml");
  const { portal } = options;
  const read = portal ? { sources: portal.alsoRead ?? [], job_boards: { sites: [portal.site] } } : { sources: [{ system: "greenhouse", board: options.board ?? "scored" }] };
  writeFileSync(search, stringify({ ...(parse(readFileSync(SEARCH, "utf8")) as Record<string, unknown>), ...read, ...options.search }));
  if (portal) writeFileSync(join(dir, "board-sessions.json"), JSON.stringify({ [portal.site]: { status: "logged-in", checkedAt: NOW } }));
  const env: Record<string, string> = {
    ...MODEL_ENV,
    AUTOPILOT_PIPELINE_TOKEN: "t".repeat(64),
    AUTOPILOT_DATA: data,
    AUTOPILOT_SEARCH: search,
    AUTOPILOT_PIPELINE: new URL("./fixtures/pipeline.yml", import.meta.url).pathname,
    AUTOPILOT_COMPANIES: join(dir, "companies.yml"),
    AUTOPILOT_ENV_FILE: join(dir, "autopilot.env"),
    AUTOPILOT_GREENHOUSE_API: `${await greenhouse.start()}/v1`,
    AUTOPILOT_PROFILE: PROFILE,
    AUTOPILOT_STAGING: join(dir, "staging"),
    AUTOPILOT_PROOF: join(dir, "proof"),
    ...options.env,
  };
  const batch = options.batch ?? 2;
  openSettings(env, dir).close();
  readyForAutopilot(data, batch);
  if (options.base !== false && options.facts !== false) {
    seedApprovedBase(data);
    env["AUTOPILOT_CLAUDE_COMMAND"] ??= baseWriter(dir, data);
  }
  let clock = Date.parse(NOW);
  const open = (): Core => openCore(data, () => new Date(clock), { env, stateDb: join(dir, "state.db"), boardSessions: join(dir, "board-sessions.json"), browser: options.browser, model: options.model, notify: options.notify, vault: options.vault, mail: options.mail, launchAgent: options.launchAgent });
  let core = open();
  t.after(async () => {
    core.close();
    greenhouse.reset();
    await greenhouse.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const give: TaskKit["give"] = (command, input = {}, who = "agent:a") => core.give(command, input, who) as Promise<Record<string, any>>;
  const filled = async (): Promise<number> => {
    const halt = core.orchestrate(20);
    let taken = 0;
    let reading = portal !== undefined;
    let quietSince = Date.now();
    for (const end = Date.now() + 20_000; Date.now() < end; await sleep(20)) {
      const { jobs, daily, waits } = (await core.give("get_autopilot", {}, "cli")) as { jobs: unknown[]; daily: { limit: number; used: number }; waits: string | null };
      if (jobs.length !== taken) [taken, quietSince] = [jobs.length, Date.now()];
      const unread = ((await core.give("list_sources", {}, "cli")) as { sources: { state: string; lastReadAt: string | null }[] }).sources.some((x) => x.state === "on" && x.lastReadAt === null);
      if (reading) {
        const task = (await give("next_task", {}, "agent:reader"))["task"];
        if (task?.kind === "read_portal") {
          await give("record_portal_postings", { task_id: task.id, postings: portal?.postings }, "agent:reader");
          await give("report_portal", { task_id: task.id, outcome: "done" }, "agent:reader");
          reading = false;
        }
      } else if (daily.used >= daily.limit || (Date.now() - quietSince > 400 && (!unread || waits !== null))) break;
    }
    await halt();
    assert.equal(reading, false, "the portal was never handed out");
    return taken;
  };
  // Autopilot takes no job while no answer is kept.
  await core.give("save_answer", { question: "What is your notice period?", answer: "none" }, "cli");
  await core.give("set_autopilot", { on: true, practice: options.practice === true, reason: "the test" }, "cli");
  await filled();
  return {
    give,
    filled,
    easyApplyHold: () => core.easyApplyHold(),
    get core() {
      return core;
    },
    orchestrate: () => core.orchestrate(20),
    breakPosting(jobId) {
      const db = openCoreDatabase(data);
      db.prepare("UPDATE autopilot_jobs SET posting = '{' WHERE job = ?").run(Number(jobId.slice(4)));
      db.close();
    },
    env,
    data,
    pass: (minutes) => void (clock += minutes * 60_000),
    async settle(jobId, want) {
      const stop = core.orchestrate(20);
      try {
        let record = await give("get_job", { job_id: jobId });
        for (const end = Date.now() + 20_000; Date.now() < end && record["progress"].state !== want; record = await give("get_job", { job_id: jobId })) await sleep(20);
        assert.equal(record["progress"].state, want, JSON.stringify(record["progress"]));
        return record;
      } finally {
        await stop();
      }
    },
    reopen() {
      core.close();
      core = open();
    },
  };
}
