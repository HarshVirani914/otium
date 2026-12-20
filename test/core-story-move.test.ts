// Moving story cards into the evidence store: an agent proposes a structured story from a
// card, a proposal that loses something of the card is refused, and only the user's approval
// makes it a story. The test gives commands and reads what they show.

import assert from "node:assert/strict";
import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { parse } from "yaml";

import { storyShape } from "../src/core/evidence.ts";
import { startCore, type Surface } from "./core-kit.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;

/** The example user's structured story, standing for what an agent would write from the card. */
const story = (id: string): any => storyShape.parse(parse(readFileSync(join(EXAMPLE, "evidence", `${id}.yml`), "utf8")));

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

const start = (t: TestContext) => startCore(t, { seed: (data) => cpSync(join(EXAMPLE, "library"), join(data, "library"), { recursive: true }) });

const states = async (s: Surface): Promise<[string, string][]> => (await done(s, "list_card_moves"))["cards"].map((c: any) => [c.id, c.state]);

const NOT_MOVED: [string, string][] = [["northwind", "not_moved"], ["price-watch", "not_moved"], ["ticket-triage", "not_moved"]];

test("a card moves: the agent reads it with its library sentences, proposes a story, the user approves it", async (t) => {
  const { http, mcp } = await start(t);
  assert.deepEqual(await states(mcp), NOT_MOVED);

  const card = await done(mcp, "get_card_move", { id: "northwind" });
  assert.match(card["card"], /facts_i_must_not_claim/);
  assert.deepEqual(card["library"].map((s: any) => s.id), ["northwind-forms", "northwind-tests", "letter-northwind"]);
  assert.deepEqual(card["library"][1].angles, ["ai-engineering", "full-stack"]);
  assert.equal(card["proposal"], null);

  const proposed = await done(mcp, "propose_story", { story: story("northwind") });
  assert.deepEqual((await states(mcp))[0], ["northwind", "proposed"]);
  assert.deepEqual((await done(http, "get_card_move", { id: "northwind" }))["proposal"]["story"], story("northwind"));
  assert.deepEqual((await done(mcp, "list_stories"))["stories"], [], "a proposal is not a story");
  assert.equal((await mcp.give("approve_story_proposal", { proposal: proposed["proposal"] })).refused, "approve_story_proposal is not yours to give.");
  assert.equal((await mcp.give("reject_story_proposal", { proposal: proposed["proposal"] })).refused, "reject_story_proposal is not yours to give.");

  const saved = await done(http, "approve_story_proposal", { proposal: proposed["proposal"] });
  assert.deepEqual([saved["story"], saved["version"], saved["who"]], [story("northwind"), 1, "dashboard"]);
  assert.deepEqual((await states(mcp))[0], ["northwind", "moved"]);
  assert.equal((await done(mcp, "get_card_move", { id: "northwind" }))["proposal"], null);
  assert.equal((await mcp.give("propose_story", { story: story("northwind") })).refused, "The story northwind is in the evidence store already; only the user changes it.");
  assert.equal((await http.give("approve_story_proposal", { proposal: proposed["proposal"] })).refused, `The proposal ${proposed["proposal"]} was approved already.`);
});

test("the example cards all move without losing anything", async (t) => {
  const { http, mcp } = await start(t);
  for (const [id] of NOT_MOVED) {
    const { proposal } = await done(mcp, "propose_story", { story: story(id) });
    await done(http, "approve_story_proposal", { proposal });
  }
  assert.deepEqual((await states(mcp)).map(([, state]) => state), ["moved", "moved", "moved"]);
});

test("a proposal that drops a number, a qualifier or an absence item of the card is refused", async (t) => {
  const { mcp } = await start(t);
  const refused = async (s: object): Promise<string> => (await mcp.give("propose_story", { story: s })).refused ?? "";
  const northwind = story("northwind");

  const noSize = { ...northwind, facts: northwind.facts.filter((f: any) => f.id !== "test-set-size"), facets: [] };
  assert.equal(await refused(noSize), "The proposal loses part of the card northwind. Missing: the number 40.");
  assert.equal(await refused({ ...northwind, absences: ["fully automated"] }), "The proposal loses part of the card northwind. Missing: the absence item “fully automated (a person still checks the flagged fields)”.");

  const watch = story("price-watch");
  const sure = { ...watch, facts: watch.facts.map((f: any) => (f.id === "users" ? { ...f, says: "30 friends used the app.", qualifiers: ["friends"], number: { ...f.number, value: "30" } } : f)) };
  assert.equal(await refused(sure), "The proposal loses part of the card price-watch. Missing: the qualifier “about” on 30.");

  assert.deepEqual(await states(mcp), NOT_MOVED);
});

/** Keeps a card's next version. Seeded through SQL because no command writes a story card any more; the move still has to hold for an older edit. */
function keepCard(data: string, path: string, content: string): void {
  const db = new DatabaseSync(join(data, "otium.db"));
  try {
    db.exec("PRAGMA busy_timeout = 10000;");
    const next = Number((db.prepare("SELECT COALESCE(MAX(version), 0) AS v FROM core_story_cards WHERE path = ?").get(path) as { v: number }).v) + 1;
    db.prepare("INSERT INTO core_story_cards (path, version, content, who, note, at) VALUES (?, ?, ?, 'user', 'edited', ?)").run(path, next, content, new Date().toISOString());
  } finally {
    db.close();
  }
}

test("a qualifier written in the card's words must stay", async (t) => {
  const { mcp, data } = await start(t);
  keepCard(data, "stories/side.yml", "id: side\nwhat_i_did: Co-developed an early version of a parser, now in testing.\n");
  const side = { id: "side", kind: "project", for_whom: "A friend", dates: "2025", role: "", team: "with_others", facts: [{ id: "parser", says: "Developed a parser.", kind: "action", tools: [], qualifiers: ["co-developed"] }], facets: [], absences: [] };
  assert.equal((await mcp.give("propose_story", { story: side })).refused, "The proposal loses part of the card side. Missing: the qualifier “early version”; the qualifier “in testing”.");
  await done(mcp, "propose_story", { story: { ...side, facts: [{ ...side.facts[0], qualifiers: ["co-developed", "early version", "in testing"] }] } });
});

test("a rejected proposal leaves the card unmoved and tells the agent why; a new one replaces a waiting one", async (t) => {
  const { http, mcp } = await start(t);
  const first = await done(mcp, "propose_story", { story: story("northwind") });
  const second = await done(mcp, "propose_story", { story: { ...story("northwind"), role: "Developer" } });
  assert.equal((await http.give("approve_story_proposal", { proposal: first["proposal"] })).refused, `The proposal ${first["proposal"]} was replaced by a newer one. Look at that one.`);

  await done(http, "reject_story_proposal", { proposal: second["proposal"], why: "my role was working student" });
  assert.deepEqual((await states(mcp))[0], ["northwind", "not_moved"]);
  assert.equal((await done(mcp, "get_card_move", { id: "northwind" }))["rejected"], "my role was working student");
  assert.equal((await http.give("approve_story_proposal", { proposal: second["proposal"] })).refused, `The proposal ${second["proposal"]} was rejected already.`);
});

test("a proposal is checked against the card as it is when the user approves", async (t) => {
  const { http, mcp, data } = await start(t);
  const { proposal } = await done(mcp, "propose_story", { story: story("northwind") });
  const { content } = await done(mcp, "get_story_card", { path: "stories/northwind.yml" });
  keepCard(data, "stories/northwind.yml", `${content}also: Cut processing to 7 minutes.\n`);
  assert.equal((await http.give("approve_story_proposal", { proposal })).refused, "The proposal loses part of the card northwind. Missing: the number 7.");
});

test("only a kept story card can be moved", async (t) => {
  const { mcp } = await start(t);
  assert.equal((await mcp.give("propose_story", { story: { ...story("northwind"), id: "nobody" } })).refused, "No story card is kept as nobody.");
  assert.equal((await mcp.give("get_card_move", { id: "nobody" })).refused, "No story card is kept as nobody.");
});
