// The evidence store: stories as structured facts, saved by the user only, kept as versions,
// exported and read back, and the evidence strength of the profile's skills. The test gives
// commands and reads what they show and the files they leave.

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { startCore, type Surface } from "./core-kit.ts";

const EXAMPLE = new URL("../examples/user-data", import.meta.url).pathname;

async function done(surface: Surface, command: string, input: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const answer = await surface.give(command, input);
  assert.equal(answer.refused, null, `${command}: ${answer.refused}`);
  return answer.data;
}

function folderFor(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "otium-evidence-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

const STORY = {
  id: "bike-shop",
  kind: "project",
  for_whom: "A local bike shop",
  dates: "2025-01 to 2025-03",
  role: "Developer",
  team: "with_others",
  facts: [
    { id: "booking", says: "Built the repair booking page.", kind: "action", tools: ["React"], qualifiers: ["co-developed", "early version"] },
    { id: "bookings", says: "The page took 20 bookings in its first month.", kind: "number", tools: [], qualifiers: [], number: { value: "20", meaning: "bookings in the first month", basis: "estimate", source: "" } },
  ],
  facets: [{ name: "client delivery", facts: ["booking", "bookings"] }],
  absences: ["built it alone"],
};

test("a story the user saves is read back with its facts, facets and absence list, by an agent too", async (t) => {
  const { http, mcp, cli } = await startCore(t);
  assert.deepEqual(await done(mcp, "list_stories"), { stories: [] });
  const saved = await done(http, "save_story", { story: STORY, based_on: 0, note: "first draft" });
  assert.deepEqual([saved["story"], saved["version"], saved["note"], saved["who"]], [STORY, 1, "first draft", "dashboard"]);

  const read = await done(mcp, "get_story", { id: "bike-shop" });
  assert.deepEqual(read["story"], STORY);
  const [line] = (await done(cli, "list_stories"))["stories"];
  assert.deepEqual([line.id, line.kind, line.for_whom, line.dates, line.role, line.team, line.version], ["bike-shop", "project", "A local bike shop", "2025-01 to 2025-03", "Developer", "with_others", 1]);
});

test("each save is a new version, a fact keeps its id, and an earlier version stays readable", async (t) => {
  const { http, cli } = await startCore(t);
  await done(http, "save_story", { story: STORY, based_on: 0 });
  const [booking, bookings] = STORY.facts;
  const second = {
    ...STORY,
    facts: [{ ...booking, says: "Built and shipped the repair booking page." }, bookings, { id: "lesson", says: "Test with the shop's staff first.", kind: "lesson", tools: [], qualifiers: [] }],
  };
  const saved = await done(cli, "save_story", { story: second, based_on: 1, note: "added the lesson" });
  assert.deepEqual([saved["version"], saved["story"].facts.map((f: any) => f.id)], [2, ["booking", "bookings", "lesson"]]);
  assert.deepEqual(saved["versions"].map((v: any) => [v.version, v.note]), [[2, "added the lesson"], [1, ""]]);
  assert.deepEqual((await done(http, "get_story", { id: "bike-shop", version: 1 }))["story"], STORY);

  assert.equal((await http.give("save_story", { story: STORY, based_on: 1 })).refused, "The story bike-shop is at version 2, not 1. Read it again and redo your change.");
  assert.equal((await http.give("save_story", { story: second, based_on: 2 })).refused, "The story bike-shop already says that.");
  assert.equal((await http.give("get_story", { id: "bike-shop", version: 9 })).refused, "The story bike-shop has no version 9.");
  assert.equal((await http.give("get_story", { id: "nobody" })).refused, "No story is kept as nobody.");
});

test("only the user saves a story", async (t) => {
  const { mcp } = await startCore(t);
  assert.equal((await mcp.give("save_story", { story: STORY, based_on: 0 })).refused, "save_story is not yours to give.");
  assert.equal((await mcp.give("import_stories", { folder: EXAMPLE })).refused, "import_stories is not yours to give.");
  assert.deepEqual(await done(mcp, "list_stories"), { stories: [] });
});

test("a story whose parts do not fit together is refused", async (t) => {
  const { http } = await startCore(t);
  const [booking, bookings] = STORY.facts;
  const refused = async (story: object): Promise<string> => (await http.give("save_story", { story, based_on: 0 })).refused ?? "";
  assert.equal(await refused({ ...STORY, facts: [booking, booking], facets: [] }), "Two facts of the story bike-shop have the id booking.");
  assert.equal(await refused({ ...STORY, facets: [{ name: "speed", facts: ["gone"] }] }), "The facet speed names a fact the story bike-shop does not hold: gone.");
  assert.equal(await refused({ ...STORY, facets: [STORY.facets[0], STORY.facets[0]] }), "Two facets of the story bike-shop are called client delivery.");
  assert.equal(await refused({ ...STORY, facts: [booking, { ...bookings, number: undefined }] }), "The fact bookings is a number, so it needs the number's value, meaning, basis and source.");
  assert.equal(await refused({ ...STORY, facts: [{ ...booking, number: bookings?.number }, bookings] }), "The fact booking has a number but is of kind action.");
  assert.deepEqual(await done(http, "list_stories"), { stories: [] });
});

test("a skill is backed when a fact of a story's newest version names it, and listed only otherwise", async (t) => {
  const { http, mcp } = await startCore(t);
  const skill = async (name: string): Promise<any> => (await done(mcp, "list_skills"))["skills"].find((s: any) => s.skill === name);
  assert.deepEqual(await skill("React"), { group: "skills", skill: "React", evidence: "listed_only", facts: [] });
  await done(http, "save_story", { story: STORY, based_on: 0 });
  assert.deepEqual(await skill("React"), { group: "skills", skill: "React", evidence: "backed", facts: [{ story: "bike-shop", fact: "booking" }] });
  assert.equal((await skill("Docker")).evidence, "listed_only");

  await done(http, "save_story", { story: { ...STORY, facts: [{ ...STORY.facts[0], tools: ["react 19"] }, STORY.facts[1]] }, based_on: 1 });
  assert.equal((await skill("React")).evidence, "backed", "a version number or another case is the same tool");
  await done(http, "save_story", { story: { ...STORY, facts: [{ ...STORY.facts[0], tools: [] }, STORY.facts[1]] }, based_on: 2 });
  assert.equal((await skill("React")).evidence, "listed_only", "an earlier version backs nothing");
});

test("weak evidence is warned about: a number with no source, near-duplicate facts, no facets and an unbacked skill", async (t) => {
  const { http, mcp } = await startCore(t);
  const [booking, bookings] = STORY.facts;
  const warnings = async (): Promise<any[]> => (await done(mcp, "list_story_warnings"))["warnings"];
  const of = async (kind: string): Promise<unknown[]> => (await warnings()).filter((w) => w.kind === kind).map((w) => [w.story, w.facts]);
  const again = { id: "booking-again", says: "Built a repair booking page.", kind: "action", tools: [], qualifiers: [] };
  await done(http, "save_story", { story: { ...STORY, facts: [booking, bookings, again], facets: [] }, based_on: 0 });

  assert.deepEqual(await of("number_without_source"), [["bike-shop", ["bookings"]]]);
  assert.deepEqual(await of("near_duplicate"), [["bike-shop", ["booking", "booking-again"]]]);
  assert.deepEqual(await of("no_facets"), [["bike-shop", []]]);
  const unbacked = (await warnings()).filter((w) => w.kind === "unbacked_skill").map((w) => w.skill);
  assert.ok(unbacked.includes("Docker") && !unbacked.includes("React"), unbacked.join(", "));

  // The user fixes each one: the number gets its source, the repeat goes and a facet is added.
  const sourced = { ...bookings, number: { ...bookings?.number, source: "the booking list" } };
  await done(http, "save_story", { story: { ...STORY, facts: [booking, sourced] }, based_on: 1 });
  assert.deepEqual((await warnings()).filter((w) => w.kind !== "unbacked_skill"), []);
});

test("facts that differ in a number are not near-duplicates", async (t) => {
  const { http } = await startCore(t);
  const fact = (id: string, says: string) => ({ id, says, kind: "action", tools: [], qualifiers: [] });
  await done(http, "save_story", { story: { ...STORY, facts: [fact("a", "Cut the nightly build to 10 minutes."), fact("b", "Cut the nightly build to 40 minutes.")], facets: [{ name: "speed", facts: ["a", "b"] }] }, based_on: 0 });
  assert.deepEqual((await done(http, "list_story_warnings"))["warnings"].filter((w: any) => w.kind === "near_duplicate"), []);
});

test("the example user's stories load in the new shape", async (t) => {
  const { http } = await startCore(t);
  const imported = await done(http, "import_stories", { folder: EXAMPLE });
  assert.deepEqual(imported["added"], ["northwind", "price-watch", "ticket-triage"]);
  const northwind = (await done(http, "get_story", { id: "northwind" }))["story"];
  assert.ok(northwind.facts.length > 0 && northwind.facets.length > 0);
  assert.deepEqual(northwind.absences, ["fully automated (a person still checks the flagged fields)"]);
  const skills = (await done(http, "list_skills"))["skills"];
  const of = (name: string): string => skills.find((s: any) => s.skill === name).evidence;
  assert.deepEqual([of("FastAPI"), of("Docker")], ["backed", "listed_only"]);
});

test("export then import into an empty store gives the same evidence", async (t) => {
  const first = await startCore(t);
  await done(first.http, "import_stories", { folder: EXAMPLE });
  await done(first.http, "save_story", { story: STORY, based_on: 0 });
  const all = async (s: Surface): Promise<unknown[]> => {
    const out = [];
    for (const { id } of (await done(s, "list_stories"))["stories"]) out.push((await done(s, "get_story", { id }))["story"]);
    return out;
  };
  const folder = folderFor(t);
  const exported = await done(first.http, "export_stories", { folder });
  assert.deepEqual([exported["written"].length, exported["backups"]], [4, []]);
  assert.deepEqual(readdirSync(join(folder, "evidence")).sort(), ["bike-shop.yml", "northwind.yml", "price-watch.yml", "ticket-triage.yml"]);

  const second = await startCore(t);
  await done(second.http, "import_stories", { folder });
  assert.deepEqual(await all(second.http), await all(first.http));
  assert.equal((await second.http.give("import_stories", { folder })).refused, "Stories are kept already. An import fills an empty database.");
});

test("an export keeps a copy of a file it replaces, and an import reads the user data directory by default", async (t) => {
  const { http, data } = await startCore(t, { seed: (data) => cpSync(join(EXAMPLE, "evidence"), join(data, "evidence"), { recursive: true }) });
  await done(http, "import_stories");
  const file = join(data, "evidence", "northwind.yml");
  writeFileSync(file, "edited by hand\n");
  const back = await done(http, "export_stories");
  assert.ok(back["written"].includes("evidence/northwind.yml"));
  assert.equal(readFileSync(back["backups"].find((b: string) => b.includes("northwind")), "utf8"), "edited by hand\n");
});

test("an import with an unreadable file keeps nothing and says which", async (t) => {
  const { http } = await startCore(t);
  const folder = folderFor(t);
  cpSync(join(EXAMPLE, "evidence"), join(folder, "evidence"), { recursive: true });
  writeFileSync(join(folder, "evidence", "zz.yml"), "id: zz\n");
  assert.match((await http.give("import_stories", { folder })).refused ?? "", /^evidence\/zz\.yml: /);
  assert.deepEqual(await done(http, "list_stories"), { stories: [] });
});
