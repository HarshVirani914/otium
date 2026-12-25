// The job list: every job found, once. Covers how reads change it (one job from
// several sources, what a failed and a complete read take off it), the fit of the saved searches,
// and the filters with what each leaves, leaves open and takes away. Reads are put in through the
// list's own seam, as the sources do; the rest goes through the commands.

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { openCoreDatabase, transaction } from "../src/core/db.ts";
import { closeFound, takeFound, type FoundPosting, type FoundRead } from "../src/search/job-list.ts";
import { startCore, type Kit } from "./core-kit.ts";

const DAY = 86_400_000;
const NOW = "2026-12-20T12:00:00.000Z";
const ago = (days: number): string => new Date(Date.parse(NOW) - days * DAY).toISOString();

function posting(id: string, over: Partial<FoundPosting> = {}): FoundPosting {
  return { id, source: "greenhouse", sourceId: id, board: "acme", company: "Acme GmbH", title: "AI Engineer", location: "Berlin", description: "", postedAt: ago(1), applyUrl: `https://boards.greenhouse.io/acme/jobs/${id}`, contentHash: id, ...over };
}

/** A core with nothing but a profile: no run, no model, no agent, no base CV. */
async function list(t: TestContext): Promise<Kit & { read: (r: Partial<FoundRead> & { postings: FoundPosting[] }, at?: string) => void; find: (query?: Record<string, unknown>) => Promise<any> }> {
  const kit = await startCore(t, { env: { AUTOPILOT_NOW: NOW } });
  const read = (r: Partial<FoundRead> & { postings: FoundPosting[] }, at = NOW): void => {
    const db = openCoreDatabase(kit.data);
    try {
      transaction(db, () => takeFound(db, { complete: null, ...r }, at));
    } finally {
      db.close();
    }
  };
  const find = async (query: Record<string, unknown> = {}) => {
    const answer = await kit.http.give("search_jobs", query);
    assert.equal(answer.refused, null, String(answer.refused));
    return answer.data as any;
  };
  return { ...kit, read, find };
}

/** What the open check and an agent do when a posting's page says it is closed. */
function closedAt(data: string, url: string): void {
  const db = openCoreDatabase(data);
  closeFound(db, url);
  db.close();
}

const titles = (found: any): string[] => found.jobs.map((j: any) => j.title);
const BOARD = { system: "greenhouse", board: "acme" } as const;

test("one job from two sources is one job with two links, the company's own first", async (t) => {
  const { read, find } = await list(t);
  read({ postings: [posting("li-1", { source: "linkedin", board: "linkedin", company: "ACME", title: "AI Engineer (m/w/d)", location: "Berlin, Germany", applyUrl: "https://www.linkedin.com/jobs/view/1" })] });
  read({ postings: [posting("1", { description: "We build agents in Python." })], complete: BOARD });
  const found = await find();
  assert.equal(found.total, 1);
  assert.deepEqual(found.jobs[0].links.map((l: any) => [l.source, l.companyPage]), [["greenhouse", true], ["linkedin", false]]);
  assert.equal(found.jobs[0].company, "Acme GmbH", "the company's own posting says what the job is");
});

test("only a company's own board gives its page: a link in an advert is never shown as one", async (t) => {
  const { read, find } = await list(t);
  read({ postings: [posting("1")], complete: BOARD }, ago(1));
  read({ postings: [posting("ba-1", { source: "bundesagentur", board: "KI", applyUrl: "https://acme-jobs.example/apply" })] });
  assert.deepEqual((await find()).jobs[0].links.map((l: any) => [l.source, l.companyPage]), [["greenhouse", true], ["bundesagentur", false]]);
});

test("a portal posting that names an outside page links to both", async (t) => {
  const { read, find } = await list(t);
  read({ postings: [posting("li-1", { source: "linkedin", board: "linkedin", pageUrl: "https://www.linkedin.com/jobs/view/1", applyUrl: "https://acme.example/jobs/9" })] });
  assert.deepEqual((await find()).jobs[0].links.map((l: any) => [l.url, l.companyPage]), [["https://acme.example/jobs/9", false], ["https://www.linkedin.com/jobs/view/1", false]]);
});

test("two openings of one name on one board stay two, and so do jobs in different cities", async (t) => {
  const { read, find } = await list(t);
  read({ postings: [posting("1"), posting("2"), posting("3", { location: "Hamburg" })], complete: BOARD });
  assert.equal((await find()).total, 3);
  read({ postings: [posting("1"), posting("2"), posting("3", { location: "Hamburg" })], complete: BOARD });
  assert.equal((await find()).total, 3, "reading again adds nothing");
});

test("a complete read takes off what its board no longer has; a failed one takes nothing", async (t) => {
  const { read, find } = await list(t);
  read({ postings: [posting("1", { title: "One" }), posting("2", { title: "Two" })], complete: BOARD }, ago(2));
  read({ postings: [posting("1", { title: "One" })] }, ago(1));
  assert.deepEqual(titles(await find()).sort(), ["One", "Two"]);
  read({ postings: [posting("1", { title: "One" })], complete: BOARD });
  assert.deepEqual(titles(await find()), ["One"]);
  read({ postings: [posting("2", { title: "Two" })] });
  assert.equal((await find()).total, 2, "a job listed again is back");
});

test("a job stays while another source still has it", async (t) => {
  const { read, find } = await list(t);
  read({ postings: [posting("1")], complete: BOARD }, ago(1));
  read({ postings: [posting("ba-1", { source: "bundesagentur", board: "KI", applyUrl: "https://www.arbeitsagentur.de/jobsuche/jobdetail/1" })] }, ago(1));
  read({ postings: [], complete: BOARD });
  const found = await find();
  assert.deepEqual(found.jobs.map((j: any) => j.links.map((l: any) => l.source)), [["bundesagentur"]]);
});

test("a job seen closed, or not seen for the days kept, leaves the list", async (t) => {
  const { read, find, data } = await list(t);
  read({ postings: [posting("1", { title: "Closed" }), posting("2", { title: "Open" })] });
  read({ postings: [posting("3", { title: "Old" })] }, ago(16));
  assert.equal((await find()).total, 2);
  closedAt(data, "https://boards.greenhouse.io/acme/jobs/1");
  assert.deepEqual(titles(await find()), ["Open"]);
});

test("the searches a job fits are matched again when one changes, and say why the others do not", async (t) => {
  const { read, find, http } = await list(t);
  read({ postings: [posting("1", { title: "AI Engineer" }), posting("2", { title: "Baker" })] });
  assert.deepEqual(titles(await find({ search: "ai-engineer" })), ["AI Engineer"]);
  const { version, profile } = (await http.give("get_profile", {})).data as any;
  const searches = profile.searches.map((s: any) => (s.id === "ai-engineer" ? { ...s, keywords: ["Baker"] } : s));
  assert.equal((await http.give("save_profile", { profile: { ...profile, searches }, based_on: version })).refused, null);
  assert.deepEqual(titles(await find({ search: "ai-engineer" })), ["Baker"]);
  const [job] = (await find({ text: "AI Engineer" })).jobs;
  const { fits } = (await http.give("get_found_job", { id: job.id })).data as any;
  assert.match(fits.find((f: any) => f.search === "ai-engineer").reason, /^title:/);
});

test("a saved search's window closes without anything being read", async (t) => {
  const { read, find } = await list(t);
  read({ postings: [posting("1", { postedAt: ago(40) })] });
  assert.equal((await find({ search: "ai-engineer" })).total, 0);
  assert.equal((await find()).total, 1);
});

test("each filter keeps what fits, sets apart what is not stated, and says what it took away", async (t) => {
  const { read, find } = await list(t);
  read({
    postings: [
      posting("1", { title: "Senior AI Engineer", location: "Munich (Hybrid)", description: "Salary: €80,000 - €95,000 per year. German C1 required. We are looking for an engineer to join our team and you will own the data with us." }),
      posting("2", { title: "Junior AI Engineer", company: "Beta AG", source: "bundesagentur", board: "KI", location: "München", description: "Gehalt: 50.000 € im Jahr. Wir suchen dich für unser Team und du bist mit uns für die Daten verantwortlich.", applyUrl: "https://www.arbeitsagentur.de/2", postedAt: ago(9) }),
      posting("3", { title: "Werkstudent KI", company: "Gamma", source: "linkedin", board: "linkedin", location: "Hamburg", applyUrl: "https://www.linkedin.com/jobs/view/3" }),
    ],
  });
  const ids = async (query: Record<string, unknown>) => (await find(query)).jobs.map((j: any) => j.links[0].url.at(-1)).sort().join("");
  const cases: [Record<string, unknown>, string][] = [
    [{}, "123"],
    [{ text: "daten verantw" }, "2"],
    [{ text: "munchen" }, "2"],
    [{ company: "beta" }, "2"],
    [{ sources: ["linkedin", "greenhouse"] }, "13"],
    [{ place: "München" }, "12"],
    [{ work_modes: ["hybrid"] }, "1"],
    [{ kinds: ["working-student"] }, "3"],
    [{ levels: ["junior"] }, "2"],
    [{ posted_within_days: 7 }, "13"],
    [{ languages: ["de"] }, "2"],
    [{ german_max: "B2" }, ""],
    [{ german_max: "C1" }, "1"],
    [{ salary: { from: 60000, period: "year" } }, "1"],
    [{ salary: { from: 60000, period: "year" }, include_unknown: ["salary"] }, "13"],
    [{ salary: { from: 60000, period: "year", currency: "USD" } }, ""],
    [{ place: "München", levels: ["senior"] }, "1"],
  ];
  for (const [query, expected] of cases) assert.equal(await ids(query), expected, JSON.stringify(query));

  const paid = await find({ salary: { from: 60000, period: "year" }, place: "München" });
  assert.deepEqual([paid.total, paid.unknown.salary, paid.removed.salary, paid.removed.place], [1, 0, 1, 0]);
  const levels = await find({ levels: ["senior"] });
  assert.equal(levels.unknown.levels, 1, "the student job states no level");
  assert.deepEqual(levels.options.levels, [{ value: "junior", n: 1 }, { value: "senior", n: 1 }], "each choice says what it would leave");
  const by = await find({ place: "München" });
  assert.deepEqual(by.options.kinds, [{ value: "full-time", n: 2 }]);
});

test("a search saved from the filters only shows, asks the sources for its text, and opens on the same jobs", async (t) => {
  const { read, find, http } = await list(t);
  read({
    postings: [
      posting("1", { title: "Senior Baker", location: "Munich (Hybrid)", description: "German C1 required. Python." }),
      posting("2", { title: "Junior Baker", company: "Beta AG", location: "München", description: "Python" }),
      posting("3", { title: "Baker", location: "Munich", description: "Python" }),
      posting("4", { title: "Senior Baker", company: "Gamma", location: "Hamburg", description: "Python" }),
    ],
  });
  const filters = { text: "python baker", place: "München", levels: ["senior"], include_unknown: ["levels"] };
  const before = titles(await find(filters)).sort();
  assert.deepEqual(before, ["Baker", "Senior Baker"]);

  const saved = await http.give("save_search", { name: "Bakeries", filters });
  assert.equal(saved.refused, null);
  const { id } = saved.data as any;
  assert.deepEqual(titles(await find({ search: id })).sort(), before, "opened by its id");
  assert.deepEqual(titles(await find({ search: id, levels: ["senior"] })), ["Senior Baker"], "and filtered further");

  const { version, profile } = (await http.give("get_profile", {})).data as any;
  const search = profile.searches.find((s: any) => s.id === id);
  assert.deepEqual([search.name, search.enabled, search.mode, search.queries, search.places, search.filters], ["Bakeries", true, "show", ["python baker"], ["München"], filters]);

  const left = (await find({ text: "junior" })).jobs[0];
  const { fits } = (await http.give("get_found_job", { id: left.id })).data as any;
  assert.deepEqual(fits.find((f: any) => f.search === id), { search: id, reason: "levels: left out by this filter" });

  const applying = profile.searches.map((s: any) => (s.id === id ? { ...s, mode: "show-and-apply" } : s));
  assert.match((await http.give("save_profile", { profile: { ...profile, searches: applying }, based_on: version })).refused ?? "", /"Bakeries".*only shows/);
  assert.match((await http.give("save_search", { name: "bakeries ", filters })).refused ?? "", /already.*"Bakeries"/);
  assert.match((await http.give("save_search", { name: "All", filters: {} })).refused ?? "", /filter/);
});

test("a search can be saved with no profile, no text and no run", async (t) => {
  const kit = await startCore(t, { env: { AUTOPILOT_NOW: NOW }, facts: false });
  assert.equal((await kit.http.give("search_jobs", {})).refused, null);
  const saved = await kit.http.give("save_search", { name: "Remote", filters: { work_modes: ["remote"] } });
  assert.equal(saved.refused, null);
  const found = await kit.http.give("search_jobs", { search: (saved.data as any).id });
  assert.deepEqual([found.refused, (found.data as any).total], [null, 0]);
});

test("a saved search finds its jobs before anything is said about availability", async (t) => {
  const kit = await startCore(t, { env: { AUTOPILOT_NOW: NOW }, facts: false });
  const search = { id: "", name: "AI", queries: ["AI Engineer"], keywords: ["AI Engineer"], country: "Germany" };
  const saved = (await kit.http.give("save_profile", { profile: { searches: [search], availability: { enrolled: true } }, based_on: 0 })).data as any;
  const db = openCoreDatabase(kit.data);
  transaction(db, () => takeFound(db, { complete: null, postings: [posting("1", { description: "Start: 1 January 2027" }), posting("2", { title: "Baker" })] }, NOW));
  db.close();
  const found = await kit.http.give("search_jobs", { search: saved.profile.searches[0].id });
  assert.equal(found.refused, null);
  assert.deepEqual(titles(found.data), ["AI Engineer"]);
});

test("a search added on the Profile page gets an id of its own to be opened by", async (t) => {
  const { http } = await list(t);
  const { version, profile } = (await http.give("get_profile", {})).data as any;
  const added = profile.searches.map((s: any) => ({ ...s, id: "", name: "Same name" }));
  const saved = (await http.give("save_profile", { profile: { ...profile, searches: added }, based_on: version })).data as any;
  const ids = saved.profile.searches.map((s: any) => s.id);
  assert.deepEqual([ids.length > 1, ids.includes(""), new Set(ids).size], [true, false, ids.length]);
});

test("a hidden job is out of the list until it is asked for or shown again, also when read again", async (t) => {
  const { read, find, http } = await list(t);
  read({ postings: [posting("1")], complete: BOARD });
  const [{ id }] = (await find()).jobs;
  await http.give("hide_found_job", { id, hidden: true });
  read({ postings: [posting("1")], complete: BOARD });
  assert.equal((await find()).total, 0);
  assert.equal((await find({ hidden: true })).total, 1);
  await http.give("hide_found_job", { id, hidden: false });
  assert.equal((await find()).total, 1);
  assert.match((await http.give("hide_found_job", { id: "found-999", hidden: true })).refused ?? "", /found-999/);
});

test("a role the ledger has is shown with its application", async (t) => {
  const { read, find, http } = await list(t);
  read({ postings: [posting("1"), posting("2", { title: "Baker" })] });
  const { job } = (await http.give("add_application", { company: "Acme", role: "AI Engineer" })).data as any;
  assert.deepEqual((await find()).jobs.map((j: any) => [j.title, j.application?.id ?? null]).sort(), [["AI Engineer", job.id], ["Baker", null]]);
  assert.deepEqual(titles(await find({ applied: false })), ["Baker"]);
});

test("each of the user's skills is counted in this week's jobs that fit a search", async (t) => {
  const { http, read } = await list(t);
  const { data } = (await http.give("get_profile")) as any;
  const search = { name: "AI", queries: ["AI Engineer"], keywords: ["AI"], enabled: true, id: "ai" };
  const saved = await http.give("save_profile", { profile: { ...data.profile, skills: ["Python 3", "C++", "AWS (S3, Lambda)", "Go", "Rust"], searches: [search] }, based_on: data.version });
  assert.equal(saved.refused, null, String(saved.refused));
  read({ postings: [
    posting("1", { description: "Python, C++ and Django. Python again." }),
    posting("2", { company: "Beta", description: "python on aws, to go further" }),
    posting("3", { company: "Gamma", title: "Accountant", description: "Python" }),
  ] });
  read({ postings: [posting("4", { company: "Delta", description: "Python" })] }, ago(8));
  const counted = (await http.give("count_skills_asked")).data as any;
  assert.equal(counted.jobs, 2, "neither the job that fits no search nor the one found earlier counts");
  assert.deepEqual(counted.skills, [{ skill: "Python 3", jobs: 2 }, { skill: "C++", jobs: 1 }, { skill: "AWS (S3, Lambda)", jobs: 1 }, { skill: "Go", jobs: 0 }, { skill: "Rust", jobs: 0 }]);
});

test("a search is counted before it is saved, and agrees with the list once it is", async (t) => {
  const { http, read, find } = await list(t);
  read({ postings: [
    posting("1", { title: "AI Engineer" }),
    posting("2", { title: "AI Engineer Intern", company: "Beta" }),
    posting("3", { title: "Senior AI Engineer", company: "Gamma" }),
    posting("4", { title: "AI Engineer", company: "Delta", postedAt: ago(20) }),
    posting("5", { title: "Accountant", company: "Epsilon" }),
    posting("6", { title: "AI Engineer", company: "Zeta" }),
  ] });
  const zeta = (await find({ company: "Zeta" })).jobs[0].id;
  await http.give("hide_found_job", { id: zeta, hidden: true });
  const draft = { name: "", queries: [], keywords: ["AI Engineer"], excluded: ["Senior"], jobTypes: ["full-time"], postedWithinDays: 7 };
  const counted = await http.give("count_search", { search: draft });
  assert.equal(counted.refused, null, String(counted.refused));
  assert.deepEqual(counted.data, { open: 5, fits: 1, leftOut: [{ why: "exclusion", jobs: 1 }, { why: "freshness", jobs: 1 }, { why: "job type", jobs: 1 }] });
  assert.equal((await http.give("get_profile") as any).data.profile.searches.some((s: any) => s.keywords.includes("AI Engineer") && s.excluded.includes("Senior")), false, "counting saves nothing");

  const { data } = (await http.give("get_profile")) as any;
  const saved = await http.give("save_profile", { profile: { ...data.profile, searches: [{ ...draft, id: "ai", name: "AI", queries: ["AI Engineer"], enabled: true }] }, based_on: data.version });
  assert.equal(saved.refused, null, String(saved.refused));
  assert.equal((await find({ search: "ai" })).total, 1);
});

test("a search for some ways of working leaves out a job that states another, and keeps one that states none", async (t) => {
  const { http, read } = await list(t);
  read({ postings: [posting("1", { location: "Berlin (hybrid)" }), posting("2", { company: "Beta", location: "Berlin (remote)" }), posting("3", { company: "Gamma" })] });
  const { data } = await http.give("count_search", { search: { keywords: ["AI"], workplace: ["hybrid"] } });
  assert.deepEqual(data, { open: 3, fits: 2, leftOut: [{ why: "work mode", jobs: 1 }] });
});

test("a search without title words fits nothing, a switched off one is counted, and one saved from the list counts its filters", async (t) => {
  const { http, read } = await list(t);
  read({ postings: [posting("1"), posting("2", { title: "Baker", company: "Beta" })] });
  const count = async (search: object) => (await http.give("count_search", { search })).data as any;
  assert.deepEqual(await count({ queries: ["AI Engineer"] }), { open: 2, fits: 0, leftOut: [] });
  assert.equal((await count({ keywords: ["AI"], enabled: false })).fits, 1);
  assert.equal((await count({ filters: { text: "baker" } })).fits, 1);
});

test("jobs come newest first in pages, and no score is given anywhere", async (t) => {
  const { read, find, http } = await list(t);
  read({ postings: Array.from({ length: 7 }, (_, i) => posting(String(i), { title: `Role ${i}`, postedAt: ago(i) })) });
  const first = await find({ size: 3 });
  assert.deepEqual([first.total, titles(first)], [7, ["Role 0", "Role 1", "Role 2"]]);
  assert.deepEqual(titles(await find({ size: 3, page: 3 })), ["Role 6"]);
  const one = (await http.give("get_found_job", { id: first.jobs[0].id })).data;
  assert.doesNotMatch(JSON.stringify([first, one]), /score/i);
});

test("20,000 jobs answer a filtered page in under 200 ms", async (t) => {
  const { read, find } = await list(t);
  const text = "We build agents in Python and you will join our team to own the data. ".repeat(40);
  read({ postings: Array.from({ length: 20_000 }, (_, i) => posting(String(i), { company: `Company ${i % 900}`, title: `${i % 3 ? "Senior" : "Junior"} Engineer ${i}`, location: i % 2 ? "Berlin" : "Hamburg", description: text, applyUrl: `https://x.example/${i}`, postedAt: ago(i % 14) })) });
  await find();
  const took: number[] = [];
  for (const query of [{ place: "Berlin", levels: ["junior"] }, { text: "python agents", posted_within_days: 7 }, { search: "ai-engineer", page: 4 }]) {
    const began = performance.now();
    await find(query);
    took.push(Math.round(performance.now() - began));
  }
  t.diagnostic(`took ${took.join(", ")} ms`);
  assert.ok(Math.max(...took) < 200, `took ${took.join(", ")} ms`);
});

test("the searches from before there were modes are still applied for; one added now only shows", async (t) => {
  const { data, http } = await startCore(t);
  const db = openCoreDatabase(data);
  const { version, data: kept } = db.prepare("SELECT version, data FROM core_profile ORDER BY version DESC LIMIT 1").get() as { version: number; data: string };
  const profile = JSON.parse(kept);
  for (const s of profile.searches) delete s.mode;
  db.prepare("INSERT INTO core_profile (version, data, who, at) VALUES (?, ?, 'user', ?)").run(version + 1, JSON.stringify(profile), NOW);
  db.close();
  openCoreDatabase(data).close();
  openCoreDatabase(data).close();
  const now = (await http.give("get_profile", {})).data as any;
  assert.deepEqual([now.version, now.profile.searches.map((s: any) => s.mode)], [version + 2, ["show-and-apply", "show-and-apply"]]);
  const { mode: _mode, ...added } = now.profile.searches[0];
  const saved = await http.give("save_profile", { profile: { ...now.profile, searches: [{ ...added, id: "new" }] }, based_on: now.version });
  assert.equal((saved.data as any).profile.searches[0].mode, "show");
});
