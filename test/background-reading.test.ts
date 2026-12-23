// Search reading by itself: which sources are due, what a failure and a missing board do to the
// next read, Search now, and the company list that grows from the jobs found. The reader is driven
// tick by tick with a fake clock over fixture servers, with no agent, no model and no run; what it
// did is asked through the commands. One test runs it in the real service.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { openCore } from "../src/core/core.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { loadPipelineConfig } from "../src/pacing/config.ts";
import { SiteLimits } from "../src/pacing/limits.ts";
import { backgroundReader } from "../src/search/reading.ts";
import { Settings } from "../src/settings/store.ts";
import { makeReady, startCore } from "./core-kit.ts";
import { fixtureProfile, NOW, SEEDS } from "./fixture-boards.ts";
import { FixtureServer } from "./fixture-server.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const FAST = { "search.rate_limit.requests_per_second": 100, "search.rate_limit.max_attempts": 1, "search.rate_limit.base_delay_ms": 1 };
const board = (system: string, name: string) => ({ system, board: name });

/** The fixture profile with one search that only shows jobs and asks for one query. */
function showOnly(dir: string): string {
  const profile = fixtureProfile();
  const search = profile.searches[0]!;
  const file = join(dir, "profile.json");
  writeFileSync(file, JSON.stringify({ ...profile, searches: [{ ...search, mode: "show", queries: ["Agenten"], places: [] }] }));
  return file;
}

async function servers(t: TestContext) {
  const [greenhouse, lever, agency] = [new FixtureServer(), new FixtureServer(), new FixtureServer()];
  const env = { AUTOPILOT_GREENHOUSE_API: `${await greenhouse.start()}/v1`, AUTOPILOT_LEVER_API: await lever.start(), AUTOPILOT_BUNDESAGENTUR_API: await agency.start(), AUTOPILOT_REGISTRY_SEEDS: SEEDS };
  t.after(async () => {
    for (const s of [greenhouse, lever, agency]) {
      s.reset();
      await s.stop();
    }
  });
  return { greenhouse, lever, agency, env };
}

/** Search over a data directory of its own, with a clock the test moves. */
async function search(t: TestContext, options: { sources?: object[]; agency?: boolean; set?: Record<string, unknown> } = {}) {
  const { env, ...boards } = await servers(t);
  const dir = mkdtempSync(join(tmpdir(), "otium-reading-"));
  makeReady(dir, false, showOnly(dir));
  const settings = Settings.open(dir);
  settings.apply({ set: { ...FAST, "search.reading.on": true, "search.sources": options.sources ?? [], "search.bundesagentur.on": options.agency ?? false, ...options.set } }, "cli");
  let at = Date.parse(NOW);
  const now = () => new Date(at);
  const places = { dataDir: dir, env, stateDb: join(dir, "state.db"), collectedPath: join(dir, "none.json.gz") };
  const core = openCore(dir, now, { env, stateDb: places.stateDb, collected: places.collectedPath });
  const db = openCoreDatabase(dir);
  t.after(() => {
    core.close();
    db.close();
    settings.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const open = (held = () => false) => backgroundReader(db, places, now, new AbortController().signal, held);
  let reader = open();
  const give = (command: string, input = {}): Promise<any> => core.give(command, input, "cli");
  return {
    ...boards,
    env,
    settings,
    places,
    now,
    give,
    /** Lets the reader do everything that is due now. */
    async read() {
      for (let before = -1, n = 0; before !== n; ) {
        before = n;
        reader.tick();
        await reader.idle();
        n = boards.greenhouse.requests.length + boards.lever.requests.length + boards.agency.requests.length;
      }
    },
    tick: () => reader.tick(),
    pass: (ms: number) => void (at += ms),
    restart: (held?: () => boolean) => void (reader = open(held)),
    source: async (key: string) => (await give("list_sources"))["sources"].find((s: any) => s.key === key),
  };
}

const boardReads = (s: FixtureServer, name: string): number => s.requests.filter((r) => r.startsWith(`/v1/boards/${name}/`)).length;
const agencyReads = (s: FixtureServer): number => s.requests.filter((r) => r.startsWith("/pc/v6/jobs")).length;

test("each source is read when it is due, with no run, agent, model or base CV", async (t) => {
  const s = await search(t, { sources: [board("greenhouse", "scored")], agency: true });
  await s.read();
  assert.deepEqual([boardReads(s.greenhouse, "scored"), agencyReads(s.agency)], [1, 1]);
  assert.ok((await s.give("search_jobs", { text: "agenten" })).total >= 1, "a search that only shows jobs is read for");
  assert.equal((await s.give("get_status")).run, null);

  s.pass(HOUR);
  await s.read();
  assert.deepEqual([boardReads(s.greenhouse, "scored"), agencyReads(s.agency)], [1, 1]);
  s.pass(HOUR);
  await s.read();
  assert.deepEqual([boardReads(s.greenhouse, "scored"), agencyReads(s.agency)], [1, 2]);
  s.pass(22 * HOUR);
  await s.read();
  assert.deepEqual([boardReads(s.greenhouse, "scored"), agencyReads(s.agency)], [2, 3]);
});

test("after a long sleep or a restart each source is read once, never what was missed", async (t) => {
  const s = await search(t, { sources: [board("greenhouse", "scored")], agency: true });
  await s.read();
  s.restart();
  await s.read();
  assert.deepEqual([boardReads(s.greenhouse, "scored"), agencyReads(s.agency)], [1, 1], "a restart reads nothing again");
  s.pass(9 * DAY);
  s.restart();
  await s.read();
  assert.deepEqual([boardReads(s.greenhouse, "scored"), agencyReads(s.agency)], [2, 2]);
});

test("a posting's details are not asked for again while they are fresh", async (t) => {
  const s = await search(t, { agency: true });
  const details = () => s.agency.requests.filter((r) => r.includes("/jobdetails/")).length;
  await s.read();
  assert.equal(details(), 2);
  s.pass(3 * HOUR);
  await s.read();
  assert.deepEqual([agencyReads(s.agency), details()], [2, 2]);
  const [job] = (await s.give("search_jobs", { text: "agenten", sources: ["bundesagentur"] })).jobs.filter((j: any) => j.title === "AI Engineer Agenten");
  assert.match((await s.give("get_found_job", { id: job.id })).text, /Python und RAG/, "the text is kept");
});

test("a failing source waits longer after each failure, and a good read ends that", async (t) => {
  const s = await search(t, { sources: [board("lever", "acme")] });
  s.lever.script("acme", { status: 500 }, { status: 500 });
  const reads = () => s.lever.requests.length;
  await s.read();
  assert.equal(reads(), 1);
  const failed = await s.source("lever:acme");
  assert.deepEqual([failed.state, failed.failures, failed.error, failed.nextReadAt], ["on", 1, "HTTP 500", new Date(Date.parse(NOW) + 30 * MINUTE).toISOString()]);
  s.pass(29 * MINUTE);
  await s.read();
  assert.equal(reads(), 1);
  s.pass(MINUTE);
  await s.read();
  assert.equal(reads(), 2);
  s.pass(59 * MINUTE);
  await s.read();
  assert.equal(reads(), 2, "the second wait is longer");
  s.pass(MINUTE);
  await s.read();
  const good = await s.source("lever:acme");
  assert.deepEqual([good.failures, good.error, good.nextReadAt], [0, null, new Date(s.now().getTime() + DAY).toISOString()]);
});

test("a source that hangs holds up no other one", async (t) => {
  const s = await search(t, { sources: [board("lever", "acme"), board("greenhouse", "scored"), board("greenhouse", "acme")] });
  const release = s.lever.hold();
  for (const end = Date.now() + 10_000; Date.now() < end && (await s.source("greenhouse:acme")).lastReadAt === null; await sleep(10)) s.tick();
  assert.notEqual((await s.source("greenhouse:scored")).lastReadAt, null);
  assert.notEqual((await s.source("greenhouse:acme")).lastReadAt, null);
  assert.equal((await s.source("lever:acme")).lastReadAt, null);
  assert.equal(s.lever.requests.length, 1, "it is not asked twice meanwhile");
  release();
  await s.read();
  assert.notEqual((await s.source("lever:acme")).lastReadAt, null);
});

test("a board not found on three separate days is no longer read; asking for it often on one day does not count", async (t) => {
  const s = await search(t, { sources: [board("greenhouse", "no-such-board")] });
  const again = async () => {
    await s.give("search_now", { sources: ["greenhouse:no-such-board"] });
    await s.read();
  };
  await s.read();
  for (let i = 0; i < 3; i++) {
    s.pass(20 * MINUTE);
    await again();
  }
  assert.equal((await s.source("greenhouse:no-such-board")).state, "on");
  for (const state of ["on", "paused"]) {
    s.pass(DAY);
    await s.read();
    assert.equal((await s.source("greenhouse:no-such-board")).state, state);
  }
  assert.match((await s.source("greenhouse:no-such-board")).why, /not found on 3 separate days/);
  const before = s.greenhouse.requests.length;
  s.pass(5 * DAY);
  await s.read();
  assert.equal(s.greenhouse.requests.length, before);
});

test("Search now reads what is asked for at once, and says what it leaves out", async (t) => {
  const s = await search(t, { sources: [board("greenhouse", "scored"), board("greenhouse", "acme")], agency: true });
  await s.read();
  s.pass(HOUR);
  const one = await s.give("search_now", { sources: ["greenhouse:scored"] });
  assert.deepEqual(one, { reading: ["greenhouse:scored"], leftOut: [] });
  await s.read();
  assert.deepEqual([boardReads(s.greenhouse, "scored"), boardReads(s.greenhouse, "acme"), agencyReads(s.agency)], [2, 1, 1]);

  const all = await s.give("search_now");
  assert.deepEqual(all.reading.toSorted(), ["bundesagentur:Agenten", "greenhouse:acme"]);
  assert.deepEqual(all.leftOut, [{ source: "greenhouse:scored", why: "read less than 10 minutes ago", from: new Date(s.now().getTime() + 10 * MINUTE).toISOString() }]);
  await assert.rejects(s.give("search_now", { sources: ["greenhouse:nobody"] }), /There is no source greenhouse:nobody/);
  await s.give("set_source", { source: "greenhouse:acme", on: false });
  assert.deepEqual((await s.give("search_now", { sources: ["greenhouse:acme"] })).leftOut, [{ source: "greenhouse:acme", why: "switched off", from: null }]);
});

test("Search now over a portal's cap or while it is stopped reads nothing from it and says when it can", async (t) => {
  const s = await search(t, { set: { "search.job_boards.sites": ["linkedin", "xing", "indeed"], "pipeline.caps.linkedin.searches": 1 } });
  const limits = new SiteLimits(s.places.stateDb, s.now);
  const pacing = loadPipelineConfig(s.settings);
  limits.use(pacing, "linkedin", "search");
  limits.report(pacing, "xing", "verification", "a puzzle");
  limits.close();
  const answer = await s.give("search_now");
  const tomorrow = new Date(Date.parse(NOW) + DAY).toISOString();
  assert.deepEqual(answer.reading, []);
  assert.deepEqual(answer.leftOut.map((l: any) => [l.source, l.from]), [["linkedin", tomorrow], ["xing", tomorrow], ["indeed", null]]);
  assert.match(answer.leftOut[0].why, /1 searches of the last 24 hours are used/);
  assert.match(answer.leftOut[1].why, /stopped for 24 hours: verification, a puzzle/);
  assert.match(answer.leftOut[2].why, /an agent reads it during a run/);
});

test("switched off, nothing is read by itself, and Search now still works", async (t) => {
  const s = await search(t, { sources: [board("greenhouse", "scored")], set: { "search.reading.on": false } });
  await s.read();
  assert.equal(boardReads(s.greenhouse, "scored"), 0);
  assert.equal((await s.source("greenhouse:scored")).nextReadAt, null);
  await s.give("search_now");
  await s.read();
  assert.equal(boardReads(s.greenhouse, "scored"), 1);
});

test("while a run reads the sources itself, the background waits", async (t) => {
  const s = await search(t, { sources: [board("greenhouse", "scored")] });
  let busy = true;
  s.restart(() => busy);
  await s.read();
  assert.equal(boardReads(s.greenhouse, "scored"), 0);
  busy = false;
  await s.read();
  assert.equal(boardReads(s.greenhouse, "scored"), 1);
});

test("an employer with a fitting job has its board added, with the reason, until the user removes it", async (t) => {
  const s = await search(t, { agency: true });
  await s.read();
  const grown = await s.source("greenhouse:scored");
  assert.equal(grown.foundBy, '"AI Engineer Agenten" at Scored GmbH fits your search "AI engineer"');
  assert.deepEqual([grown.kind, grown.state, grown.removable], ["company_board", "on", true]);
  assert.equal(boardReads(s.greenhouse, "scored"), 1, "it is read like any board");
  assert.equal(await s.source("greenhouse:lingo"), undefined, "a job that fits no search adds nothing");

  await s.give("remove_board", { source: "greenhouse:scored" });
  assert.equal(await s.source("greenhouse:scored"), undefined);
  s.pass(3 * HOUR);
  await s.read();
  assert.equal(await s.source("greenhouse:scored"), undefined, "a removed company does not come back by itself");
  await s.give("add_board", { url: "https://boards.greenhouse.io/scored" });
  assert.equal((await s.source("greenhouse:scored")).foundBy, null, "the user added it");
});

test("an employer known by name in the company lists that ship with Otium has its board read too", async (t) => {
  const s = await search(t, { agency: true });
  await s.read();
  assert.equal((await s.source("greenhouse:acme")).foundBy, '"Machine Learning Engineer Agenten" at ACME Corp fits your search "AI engineer"');
  assert.equal(boardReads(s.greenhouse, "acme"), 1);
  assert.equal(await s.source("lever:https://jobs.eu.lever.co/euco"), undefined, "the lists are not read as a whole");
});

test("the company list stops growing at its limit", async (t) => {
  const s = await search(t, { agency: true, set: { "search.reading.most_found": 0 } });
  await s.read();
  assert.equal((await s.give("list_sources"))["sources"].filter((x: any) => x.foundBy !== null).length, 0);
});

test("in the real service the list fills by itself", async (t) => {
  const { env } = await servers(t);
  const data = (dir: string): void => {
    const settings = Settings.open(dir);
    settings.apply({ set: { ...FAST, "search.reading.on": true, "search.sources": [board("greenhouse", "scored")] } }, "cli");
    settings.close();
  };
  const { http, mcp } = await startCore(t, { env: { ...env, AUTOPILOT_NOW: NOW }, seed: data });
  let total = 0;
  for (const end = Date.now() + 20_000; Date.now() < end && total === 0; await sleep(50)) total = (await http.give("search_jobs")).data["total"];
  assert.ok(total > 0);
  assert.equal((await mcp.give("search_now")).refused, null, "an agent may ask for it too");
});
