// Drives the core through its three surfaces as their users do: the agent tools over MCP
// on the real service, the dashboard's HTTP API on the real review process and
// `otium <command>` on the real CLI, all over one user data directory.

import { Settings } from "../src/settings/store.ts";
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { DatabaseSync } from "node:sqlite";
import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { parseSettings } from "../src/core/document-settings.ts";
import { seedDocuments } from "../src/core/documents.ts";
import { WEEKDAYS } from "../src/pacing/config.ts";
import { profileShape } from "../src/profile/profile.ts";
import { saveProfile } from "../src/profile/store.ts";
import { FakeModel } from "./fake-model.ts";
import { fakePdf } from "./fake-pdf.ts";
import { PipelineHarness } from "./harness.ts";
import { startReviewUi } from "./review-kit.ts";

const CLI = new URL("../src/cli/main.ts", import.meta.url).pathname;
export const AGENT = "core-test-agent";

export interface Answer {
  /** The refusal message, or null when the command was carried out. */
  refused: string | null;
  data: Record<string, any>;
}

export interface Described {
  name: string;
  input: Record<string, unknown>;
}

export interface Surface {
  name: "mcp" | "http" | "cli";
  commands(): Promise<Described[]>;
  give(command: string, input?: Record<string, unknown>): Promise<Answer>;
}

const EXAMPLE = new URL("../examples/user-data/", import.meta.url).pathname;

/** The model settings preflight looks for, naming an endpoint nothing listens on; a started server gets a fake one. */
export const MODEL_ENV = { AUTOPILOT_MODEL_PROXY: "127.0.0.1:0", AUTOPILOT_MODEL_API: "http://127.0.0.1:9/v1", AUTOPILOT_MODEL_MODELS: "test-model" };

/** Puts into a user data directory the files tailoring and applying need. */
export function makeReady(data: string, documents = true, profile?: string, facts = true): void {
  if (facts) {
    // The profile is saved as the user saves it.
    const kept = openCoreDatabase(data);
    const at = new Date().toISOString();
    try {
      transaction(kept, () => {
        saveProfile({ db: kept, who: "cli", reason: "the example user's profile", at }, profileShape.parse(JSON.parse(readFileSync(profile ?? join(EXAMPLE, "profile", "profile.json"), "utf8"))), 0);
      });
    } finally {
      kept.close();
    }
  }
  // The judge and the mail reader run where the writer does, so no test needs LISA to be up.
  const roles = Settings.open(data);
  try {
    // The Bundesagentur is on by default, and no test may ask the live service. Reading in the
    // background would add requests to those a test counts; its own tests switch it on.
    roles.apply({ set: { "models.judge": "claude", "models.mail": "claude", "search.bundesagentur.on": false, "search.reading.on": false } }, "cli");
  } finally {
    roles.close();
  }
  if (!documents) return;
  // The documents of the example user, kept in the database as an import would keep them.
  const settings = parseSettings(JSON.parse(readFileSync(join(EXAMPLE, "documents", "documents.json"), "utf8")));
  const found = settings.files.map(({ file }) => ({ file, content: Buffer.from(fakePdf(file), "latin1"), pages: 1 }));
  const db = openCoreDatabase(data);
  try {
    transaction(db, () => seedDocuments({ db, who: "cli", reason: "the example user's documents", at: new Date().toISOString() }, { settings, found, skipped: [] }));
  } finally {
    db.close();
  }
}

/** Sets a ready user data directory up for Autopilot to take `jobs` jobs at once, on any day and whatever they score. */
export function readyForAutopilot(data: string, jobs: number): void {
  const settings = Settings.open(data);
  try {
    settings.apply({ set: { "agent.start": "claude", "search.reading.on": true, "pipeline.autopilot.daily": jobs, "pipeline.autopilot.at_a_time": Math.min(jobs, 10), "pipeline.autopilot.min_score": 0, "pipeline.autopilot.days": [...WEEKDAYS] } }, "cli");
  } finally {
    settings.close();
  }
}

/** Switches Autopilot on over the dashboard's surface and waits until it has taken as many jobs; the service was started over readyForAutopilot. */
export async function switchAutopilotOn(kit: Kit, jobs = 1): Promise<void> {
  const give = async (command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> => {
    const { refused, data } = await kit.http.give(command, input);
    if (refused !== null) throw new Error(`${command}: ${refused}`);
    return data;
  };
  await give("save_answer", { question: "What is your notice period?", answer: "none" });
  await give("set_autopilot", { on: true, reason: "the test" });
  let last: Record<string, any> = {};
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) {
    last = await give("get_autopilot");
    if (last["jobs"].length >= jobs) return;
  }
  throw new Error(`Autopilot took no job: ${JSON.stringify(last)}`);
}

export interface Kit {
  mcp: Surface;
  http: Surface;
  cli: Surface;
  all: Surface[];
  data: string;
  /** Where `otium login` would store the portals' sessions. */
  sessions: string;
  pipeline: PipelineHarness;
}

export interface Options {
  /** More environment for every surface and the server. */
  env?: Record<string, string>;
  /** The search.yml the settings are seeded from; without it, one that reads no company board. */
  search?: string;
  /** Changes the ready user data directory before anything opens it. */
  seed?: (data: string) => void;
  /** False leaves the database without documents, as a user has before an import. */
  documents?: boolean;
  /** False leaves the database without a profile, as a user has before the first import. */
  facts?: boolean;
}

// No test reads a live board: an adapter a test does not point at a fixture server finds nothing listening.
const NO_BOARDS = Object.fromEntries(
  ["GREENHOUSE", "LEVER", "ASHBY", "SMARTRECRUITERS", "WORKDAY", "PERSONIO", "RECRUITEE", "JOIN", "WORKABLE", "SOFTGARDEN", "DVINCI", "BUNDESAGENTUR"].map(
    (system) => [`AUTOPILOT_${system}_API`, "http://127.0.0.1:9"],
  ),
);

export async function startCore(t: TestContext, options: Options = {}): Promise<Kit> {
  const pipeline = new PipelineHarness();
  const data = join(pipeline.dir, "data");
  makeReady(data, options.documents !== false, undefined, options.facts !== false);
  options.seed?.(data);
  // A model that does not answer would pause Autopilot.
  const model = new FakeModel();
  const modelApi = await model.start();
  t.after(() => model.stop());
  const sessions = join(pipeline.dir, "board-sessions.json");
  const search = join(pipeline.dir, "search.yml");
  writeFileSync(search, options.search ?? "job_boards:\n  sites: [linkedin, xing]\nbundesagentur:\n  on: false\n");
  const env = {
    AUTOPILOT_DATA: data,
    AUTOPILOT_ENV_FILE: join(pipeline.dir, "autopilot.env"),
    AUTOPILOT_SEARCH: search,
    // Not the checkout's companies.yml, whose boards would be read.
    AUTOPILOT_COMPANIES: join(pipeline.dir, "companies.yml"),
    AUTOPILOT_CORE_TICK_MS: "50",
    AUTOPILOT_STAGING: join(pipeline.dir, "staging"),
    ...NO_BOARDS,
    AUTOPILOT_STATE_DB: pipeline.dbPath,
    AUTOPILOT_BOARD_SESSIONS: sessions,
    AUTOPILOT_PIPELINE_TOKEN: pipeline.token,
    ...MODEL_ENV,
    AUTOPILOT_MODEL_API: modelApi,
    ...options.env,
  };
  pipeline.env = env;
  t.after(() => pipeline.dispose());
  await pipeline.start();

  const client = new Client({ name: AGENT, version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(pipeline.url ?? ""), {
      requestInit: { headers: { Authorization: `Bearer ${pipeline.token}` } },
    }),
  );
  t.after(() => client.close());
  const review = await startReviewUi(t, env);

  const mcp: Surface = {
    name: "mcp",
    async commands() {
      const { tools } = await client.listTools();
      return tools.map((x) => ({ name: x.name, input: x.inputSchema as Record<string, unknown> }));
    },
    async give(command, input = {}) {
      const raw = (await client.callTool({ name: command, arguments: input })) as CallToolResult;
      const first = raw.content[0];
      const text = first?.type === "text" ? first.text : "";
      return { refused: raw.isError ? text : null, data: raw.structuredContent ?? {} };
    },
  };
  const http: Surface = {
    name: "http",
    async commands() {
      return (await review.json<{ commands: Described[] }>("/api/commands")).commands;
    },
    async give(command, input = {}) {
      const res = await review.post(`/api/commands/${command}`, input);
      return res.status === 200 ? { refused: null, data: res.data } : { refused: String(res.data["error"]), data: {} };
    },
  };
  const run = (args: string[]) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
      execFile(process.execPath, [CLI, ...args], { env: { PATH: process.env["PATH"] ?? "", ...env } }, (error, stdout, stderr) => {
        resolve({ code: error ? Number(error.code) : 0, stdout, stderr });
      });
    });
  const cli: Surface = {
    name: "cli",
    async commands() {
      return (JSON.parse((await run(["commands"])).stdout) as { commands: Described[] }).commands;
    },
    async give(command, input = {}) {
      const flags = Object.entries(input).map(([k, v]) => `--${k.replaceAll("_", "-")}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
      const res = await run([command, ...flags]);
      return res.code === 0 ? { refused: null, data: JSON.parse(res.stdout) } : { refused: res.stderr.trim().split("\n\n")[0] ?? "", data: {} };
    },
  };
  return { mcp, http, cli, all: [mcp, http, cli], data, sessions, pipeline };
}

/**
 * Takes the profile out of the database and puts it back, for a test of what a run does without
 * one. A profile version is never removed by a command, so the rows are moved aside; this is the
 * only way to make the profile unreadable now that no file stands in for it.
 */
export function hideFacts(data: string, hidden: boolean): void {
  const db = new DatabaseSync(join(data, "otium.db"));
  try {
    db.exec("PRAGMA busy_timeout = 10000;");
    db.exec(
      hidden
        ? "CREATE TABLE IF NOT EXISTS core_profile_away AS SELECT * FROM core_profile; DELETE FROM core_profile;"
        : "INSERT INTO core_profile SELECT * FROM core_profile_away; DROP TABLE core_profile_away;",
    );
  } finally {
    db.close();
  }
}
