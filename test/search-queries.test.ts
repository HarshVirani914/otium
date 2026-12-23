// What the sources are asked for: the queries of the enabled saved searches and nothing else.
// Covers how queries of several searches merge, where they look, what each portal and the
// Bundesagentur gets, the one-time move of the earlier keyword settings, and the refusal of a
// search that asks for nothing. The earlier settings are seeded through SQL, since none exists.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";

import { pageKind, searchUrl } from "../src/boards/sites.ts";
import { openCoreDatabase } from "../src/core/db.ts";
import { loadSearch } from "../src/discovery/search.ts";
import { profileShape } from "../src/profile/profile.ts";
import { keptProfile } from "../src/profile/store.ts";
import { DEFINITIONS } from "../src/settings/definitions.ts";
import { SITES } from "../src/pacing/config.ts";
import { Settings } from "../src/settings/store.ts";
import { startCore } from "./core-kit.ts";
import { fixtureProfile } from "./fixture-boards.ts";

const BASE = { id: "a", name: "A", enabled: true, mode: "show-and-apply", keywords: ["AI"], queries: ["AI Engineer"], excluded: [], places: [], country: "Germany", remote: true, workplace: [], jobTypes: ["full-time"], levels: [], postedWithinDays: 7 };

function loaded(searches: object[], set: Record<string, unknown> = {}) {
  const settings = Settings.memory();
  settings.apply({ set }, "test");
  return loadSearch(settings, profileShape.parse({ ...fixtureProfile(), searches }));
}

test("the queries are those of the enabled searches, and one two searches share is asked once, for both", () => {
  const { queries } = loaded([
    BASE,
    { ...BASE, id: "b", name: "B", queries: ["ai engineer ", "Werkstudent KI"], jobTypes: ["working-student"], levels: ["entry"], postedWithinDays: 14 },
    { ...BASE, id: "c", name: "C", enabled: false, queries: ["Baker"] },
  ]);
  assert.deepEqual(queries.map((q) => [q.query, q.location, q.postedWithinDays]), [["AI Engineer", "Deutschland", 14], ["Werkstudent KI", "Deutschland", 14]]);
  assert.deepEqual(queries[0]!.searches, ["A", "B"]);
  assert.deepEqual(queries[0]!.jobTypes, ["full-time", "working-student"]);
  assert.deepEqual(queries[0]!.levels, [], "one of them takes any level");
});

test("a few places are each asked; many places, or remote roles too, ask the whole country", () => {
  const where = (over: object) => loaded([{ ...BASE, ...over }]).queries.map((q) => q.location);
  assert.deepEqual(where({ places: ["Berlin", "Hof"], remote: false }), ["Berlin", "Hof"]);
  assert.deepEqual(where({ places: ["Berlin", "Hof"], remote: true }), ["Deutschland"]);
  assert.deepEqual(where({ places: ["Berlin", "Hof", "Bonn", "Köln"], remote: false }), ["Deutschland"]);
  assert.deepEqual(where({ places: ["Germany", "Berlin"], remote: false }), ["Deutschland"]);
  assert.deepEqual(where({ places: [], country: "Austria", remote: false }), ["Österreich"]);
  assert.deepEqual(where({ places: ["Porto", "Lisbon", "Braga", "Faro"], country: "", remote: false }), ["Porto", "Lisbon", "Braga", "Faro"], "no country to ask instead");
  assert.deepEqual(where({ places: [], country: "" }), [""], "anywhere");
});

test("the Bundesagentur is asked for the queries of searches in Germany, unless it is switched off", () => {
  const searches = [BASE, { ...BASE, id: "b", queries: ["Werkstudent KI"], places: ["Hof"], remote: false }, { ...BASE, id: "c", queries: ["Baker"], country: "Austria" }];
  assert.deepEqual(loaded(searches).bundesagenturSearches, ["AI Engineer", "Werkstudent KI @ Hof"]);
  assert.deepEqual(loaded(searches, { "search.bundesagentur.radius_km": 50 }).bundesagenturSearches, ["AI Engineer", "Werkstudent KI @ Hof +50km"]);
  assert.deepEqual(loaded([{ ...BASE, queries: ["C++ @ Edge"] }]).bundesagenturSearches, ["C Edge"], "+ and @ separate the parts of its searches");
  assert.deepEqual(loaded(searches, { "search.bundesagentur.on": false }).bundesagenturSearches, []);
});

test("LinkedIn is asked for the levels a search names, and never limited to beginners for a full-time search", () => {
  const level = (over: object) => {
    const [q] = loaded([{ ...BASE, ...over }]).queries;
    return new URL(searchUrl("linkedin", q!)).searchParams.get("f_E");
  };
  assert.equal(level({}), null);
  assert.equal(level({ levels: ["junior", "mid"] }), "2,3,4");
  assert.equal(level({ jobTypes: ["working-student", "internship"] }), "1,2");
});

test("no place is left out of the address, not sent empty", () => {
  for (const site of ["linkedin", "xing", "stepstone", "indeed"] as const) assert.doesNotMatch(searchUrl(site, { query: "KI", location: "", postedWithinDays: 7, jobTypes: [], levels: [] }), /location=|[?&]l=|\/in-/, site);
});

test("every search address counts as a search, with a place or without one", () => {
  for (const site of SITES) {
    for (const location of ["Deutschland", ""]) assert.equal(pageKind(site, searchUrl(site, { query: "KI", location, postedWithinDays: 7, jobTypes: [], levels: [] })), "search", `${site} ${location}`);
  }
});

test("no setting says what to look for", () => {
  const keys = DEFINITIONS.map((d) => d.key);
  assert.deepEqual(keys.filter((k) => /^search\.(job_boards|bundesagentur|titles)\b/.test(k)).sort(), ["search.bundesagentur.max_pages", "search.bundesagentur.on", "search.bundesagentur.radius_km", "search.job_boards.sites"]);
});

test("an enabled search without a query is refused, and one switched off is kept", async (t) => {
  const { http } = await startCore(t);
  const { version, profile } = (await http.give("get_profile", {})).data as { version: number; profile: { searches: object[] } };
  const save = (search: object) => http.give("save_profile", { profile: { ...profile, searches: [search] }, based_on: version });
  assert.match((await save({ ...BASE, queries: [] })).refused ?? "", /The search "A" asks for nothing/);
  assert.equal((await save({ ...BASE, queries: [], enabled: false })).refused, null);
});

test("the searches are shown as the sources are asked, with what a reading costs of each portal's cap", async (t) => {
  const { mcp } = await startCore(t);
  const shown = (await mcp.give("list_searches", {})).data as { queries: { query: string }[]; portals: { site: string; searches: number; cap: number | null }[] };
  assert.ok(shown.queries.length > 0);
  assert.deepEqual(shown.portals.map((p) => [p.site, p.searches]), [["linkedin", shown.queries.length], ["xing", shown.queries.length]]);
  assert.equal(shown.portals[0]!.cap, 16);
});

// --- The one-time move ---------------------------------------------------------------

const AT = "2026-12-01T09:00:00.000Z";

function earlier(t: TestContext, searches: object[], rows: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "otium-queries-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openCoreDatabase(dir);
  const old = searches.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== "queries")));
  db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (1, ?, 'user', ?)").run(JSON.stringify({ ...fixtureProfile(), searches: old }), AT);
  db.close();
  Settings.open(dir).close();
  const raw = new DatabaseSync(join(dir, "otium.db"));
  for (const [key, value] of Object.entries(rows)) raw.prepare("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'user')").run(key, JSON.stringify(value), AT);
  raw.close();
  return dir;
}

function opened(dir: string) {
  const db = openCoreDatabase(dir);
  const kept = keptProfile(db)!;
  db.close();
  const settings = Settings.open(dir);
  const sites = settings.get("search.job_boards.sites");
  settings.close();
  return { version: kept.version, queries: kept.profile.searches.map((s) => s.queries), sites };
}

test("the earlier keywords become the queries of the search whose kind of job they name, once", (t) => {
  const dir = earlier(t, [BASE, { ...BASE, id: "b", name: "B", jobTypes: ["working-student", "internship"] }], {
    "search.bundesagentur.keywords": ["Werkstudent KI", "Praktikum KI"],
    "search.job_boards.keywords": ["Werkstudent KI", "Junior AI Engineer", "Working Student AI", "Werkstudent A", "Werkstudent B", "Werkstudent C"],
  });
  const moved = opened(dir);
  assert.deepEqual(moved.queries, [["Junior AI Engineer"], ["Werkstudent KI", "Praktikum KI", "Working Student AI", "Werkstudent A", "Werkstudent B"]]);
  assert.deepEqual(moved.sites, ["linkedin", "xing", "stepstone", "indeed"], "portals that were read stay on");
  assert.equal(moved.version, 2);
  assert.deepEqual(opened(dir), moved, "a second opening changes nothing");
});

test("a search no earlier keyword fits asks for its first title words, and portals never used stay off", (t) => {
  const { queries, sites } = opened(earlier(t, [{ ...BASE, keywords: ["C++ Engineer", "ML", "LLM", "NLP", "RAG", "KI"] }], {}));
  assert.deepEqual(queries, [["C++ Engineer", "ML", "LLM", "NLP", "RAG"]]);
  assert.deepEqual(sites, []);
});

test("portal searches the user edited are moved with the portals they were on for", (t) => {
  const { queries, sites } = opened(earlier(t, [BASE], { "search.job_boards.searches": [{ site: "xing", keywords: "Data Engineer", location: "Berlin", on: true }, { site: "linkedin", keywords: "Baker", location: "Berlin", on: false }] }));
  assert.deepEqual([queries, sites], [[["Data Engineer"]], ["xing"]]);
});

test("a portal that was named but not read is not switched on by the move", (t) => {
  const all = ["linkedin", "xing", "stepstone", "indeed"];
  const search = (site: string, on: boolean) => ({ site, keywords: "Data Engineer", location: "Berlin", on });
  const sites = (rows: Record<string, unknown>) => opened(earlier(t, [BASE], { "search.job_boards.sites": all, ...rows })).sites;
  assert.deepEqual(sites({ "search.job_boards.searches": [search("xing", true), search("linkedin", false)] }), ["xing"]);
  assert.deepEqual(sites({ "search.job_boards.searches": [search("xing", false)] }), [], "every search was off");
  assert.deepEqual(sites({}), [], "no keyword, so none was read");
  assert.deepEqual(opened(earlier(t, [BASE], { "search.job_boards.sites": ["xing"], "search.job_boards.keywords": ["KI"] })).sites, ["xing"], "the user's own list stays");
});
