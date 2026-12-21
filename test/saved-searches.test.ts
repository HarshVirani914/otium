// Saved searches and profile facts: what discovery looks for, filters and scores comes from the
// searches the user saved in the profile, and nothing in it assumes a student, a role type or a
// country. Driven through the filters, the scoring and the profile readers with the example user.

import assert from "node:assert/strict";
import { test } from "node:test";

import { hardFilterReason } from "../src/discovery/filters.ts";
import { scorePosting } from "../src/discovery/scoring.ts";
import { loadSearch } from "../src/discovery/search.ts";
import type { Posting } from "../src/discovery/posting.ts";
import { logisticsOf, skillsOf } from "../src/profile/facts.ts";
import { profileShape, type Profile } from "../src/profile/profile.ts";
import { fixtureProfile, NOW, SEARCH } from "./fixture-boards.ts";
import { yamlSettings } from "./yaml-settings.ts";

const now = new Date(NOW);

const FULL_TIME = { id: "full-time", name: "AI engineer", enabled: true, keywords: ["AI Engineer", "Machine Learning Engineer"], excluded: ["Sales"], places: ["Berlin"], country: "Germany", remote: true, workplace: [], jobTypes: ["full-time"], levels: ["junior", "mid"], postedWithinDays: 30 };
const STUDENT = { id: "working-student", name: "Working student", enabled: true, keywords: ["AI", "Machine Learning"], excluded: [], places: ["Berlin", "Nuremberg"], country: "Germany", remote: true, workplace: [], jobTypes: ["working-student", "internship"], levels: [], postedWithinDays: 30 };

function withSearches(searches: object[], change: (p: Profile) => void = () => {}): Profile {
  const profile = profileShape.parse({ ...fixtureProfile(), searches });
  change(profile);
  return profile;
}

function posting(title: string, over: Partial<Posting> = {}): Posting {
  return {
    id: "job-1", source: "greenhouse", sourceId: "1", board: "acme", company: "Acme", title, location: "Berlin, Germany",
    description: "We use Python and PyTorch.", postedAt: "2026-11-10T08:00:00.000Z", applyUrl: "https://example.com/1", contentHash: "h",
    firstSeen: "2026-11-10T08:00:00.000Z", lastSeen: NOW, mergeKey: "acme|t|berlin", canonicalId: null, ...over,
  } as Posting;
}

const searchOf = (profile: Profile) => loadSearch(yamlSettings(SEARCH), profile);

test("the example user has two searches, and a posting passes for the kind of search it fits", () => {
  const profile = fixtureProfile();
  assert.deepEqual(profile.searches.map((s) => [s.name, s.jobTypes]), [["AI engineer", ["full-time"]], ["Working student", ["working-student", "internship"]]]);
  const config = searchOf(profile);
  const l = logisticsOf(profile);
  assert.equal(hardFilterReason(posting("AI Engineer (m/w/d)"), l, config, now), null, "a full-time role is found by the full-time search");
  assert.equal(hardFilterReason(posting("Werkstudent AI (m/w/d)"), l, config, now), null, "a working-student role is found by the student search");
  assert.match(hardFilterReason(posting("Werkstudent Sales Operations"), l, config, now) ?? "", /title|exclusion/, "a role neither search wants is filtered");
});

test("a search finds only the job types it names, and a disabled search finds nothing", () => {
  const profile = withSearches([FULL_TIME, { ...STUDENT, enabled: false }]);
  const config = searchOf(profile);
  const l = logisticsOf(profile);
  assert.equal(hardFilterReason(posting("AI Engineer"), l, config, now), null);
  assert.match(hardFilterReason(posting("Werkstudent AI Engineer"), l, config, now) ?? "", /job type|title/, "a working-student role is not what the full-time search asks for, and the student search is off");
});

test("a search's exclusions, places and freshness apply to that search alone", () => {
  const profile = withSearches([{ ...FULL_TIME, excluded: ["Manager"], postedWithinDays: 5 }, { ...STUDENT, keywords: ["Data"], places: ["Hamburg"] }]);
  const config = searchOf(profile);
  const l = logisticsOf(profile);
  assert.match(hardFilterReason(posting("AI Engineer Manager"), l, config, now) ?? "", /exclusion|title/);
  assert.match(hardFilterReason(posting("AI Engineer", { postedAt: "2026-11-01T08:00:00.000Z" }), l, config, now) ?? "", /freshness/, "the full-time search takes five days");
  assert.equal(hardFilterReason(posting("Data Intern", { location: "Hamburg, Germany" }), l, config, now), null, "the student search takes Hamburg");
});

test("a word in an exclusion is a whole word: Java does not drop JavaScript", () => {
  const profile = withSearches([{ ...FULL_TIME, keywords: ["Engineer"], excluded: ["Java"] }]);
  const config = searchOf(profile);
  const l = logisticsOf(profile);
  assert.match(hardFilterReason(posting("Java Engineer"), l, config, now) ?? "", /exclusion/);
  assert.equal(hardFilterReason(posting("JavaScript Engineer"), l, config, now), null);
});

test("scoring rewards a match with the search's job type and level, and favours no role type by itself", () => {
  const profile = withSearches([FULL_TIME]);
  const config = searchOf(profile);
  const l = logisticsOf(profile);
  const skills = skillsOf(profile);
  const fullTime = scorePosting(posting("AI Engineer"), l, config, skills, now);
  const junior = scorePosting(posting("Junior AI Engineer"), l, config, skills, now);
  const student = scorePosting(posting("Werkstudent AI Engineer"), l, config, skills, now);
  assert.ok(fullTime.roleType.score > student.roleType.score, "a role the search names beats one it does not");
  assert.ok(junior.roleType.score >= fullTime.roleType.score, "a level the search names is rewarded too");
  const studentSearch = scorePosting(posting("Werkstudent AI Engineer"), l, searchOf(withSearches([STUDENT])), skills, now);
  assert.equal(studentSearch.roleType.score, fullTime.roleType.score, "the same match scores the same for either kind of search");
});

test("nothing throws or scores differently because the study fields are missing", () => {
  const profile = withSearches([FULL_TIME], (p) => {
    p.availability.studentUntil = "";
    p.availability.enrolled = false;
  });
  const l = logisticsOf(profile);
  assert.equal(l.studentUntil, null);
  const config = searchOf(profile);
  assert.equal(hardFilterReason(posting("AI Engineer"), l, config, now), null);
  assert.equal(hardFilterReason(posting("Werkstudent AI", { description: "Starting October 2027. 12 months." }), l, searchOf(withSearches([STUDENT], (p) => { p.availability.enrolled = false; })), now), null, "no enrolment, no study-end filter");
  assert.doesNotThrow(() => scorePosting(posting("AI Engineer"), l, config, skillsOf(profile), now));
});

test("enrolment is a fact only a student has: a student's role that runs past the end is filtered", () => {
  const profile = withSearches([STUDENT], (p) => {
    p.availability.enrolled = true;
    p.availability.studentUntil = "2027-05";
  });
  const l = logisticsOf(profile);
  assert.ok(l.studentUntil instanceof Date);
  const late = posting("Werkstudent AI", { description: "Starting October 2027. 12 months." });
  assert.match(hardFilterReason(late, l, searchOf(profile), now) ?? "", /study end/);
});

test("with no saved search, discovery has nothing to look for and says so", () => {
  const profile = withSearches([]);
  assert.throws(() => searchOf(profile), /saved search/i);
});

test("the settings no longer carry student scores or a search document's role words", async () => {
  const { DEFINITIONS } = await import("../src/settings/definitions.ts");
  const keys: string[] = DEFINITIONS.map((d) => d.key);
  assert.deepEqual(keys.filter((k) => /role_type\.(student|full_time_after_study)|dealbreakers\.enrolment|^search\.(titles|exclusions|locations|freshness_days)/.test(k)), []);
});
