// Tailoring from an approved base CV: what code refuses in the writer's selection and text, the
// keywords it records, the logistics it writes itself, and how many model calls a job costs.
// Driven through writeFromBase with stand-in writer and judge, as the pipeline calls it.

import assert from "node:assert/strict";
import { test } from "node:test";

import { contentShape } from "../src/basecv/shape.ts";
import type { Base } from "../src/basecv/store.ts";
import { profileShape, type Profile } from "../src/profile/profile.ts";

import { base, BULLET, GOOD, POSTING, profile, setupFromBase as setup, withLetter } from "./from-base-kit.ts";

test("a clean answer is written from the base: its text, not the model's, and one writer call", async (t) => {
  const s = setup(t, [GOOD]);
  const out = await s.run();
  assert.deepEqual(out.problems, []);
  assert.equal(s.calls.writer.length, 1, "no rewrite when nothing failed");
  assert.equal(s.calls.judge.length, 1);
  const job = s.cv().experience[0];
  assert.deepEqual(job.bullets, ["Deployed the services with Docker.", BULLET], "the order is the writer's, the words the base's");
  assert.deepEqual([job.title, job.company], ["Software Developer", "Northwind Logistics GmbH"]);
  assert.equal(s.cv().headline, "Machine Learning Engineer");
  assert.equal(out.base, "ai-engineer");
  assert.equal(out.baseVersion, 2);
});

test("a bullet id that is not in the base is refused, once rewritten, then the job is held", async (t) => {
  const s = setup(t, [{ ...GOOD, sections: [{ ref: "experience:dev", bullets: ["b1", "b99"] }] }]);
  const out = await s.run();
  assert.equal(s.calls.writer.length, 2, "one rewrite and no more");
  assert.match(s.calls.writer[1]!, /b99/, "the rewrite is told what was wrong");
  assert.ok(out.problems.some((p) => /b99/.test(p)), out.problems.join("\n"));
});

test("a bullet of another entry under this one is refused too", async (t) => {
  const s = setup(t, [{ ...GOOD, sections: [{ ref: "experience:dev", bullets: ["b4"] }] }]);
  assert.ok((await s.run()).problems.some((p) => /b4/.test(p)));
});

test("a rewrite that fixes the answer ends clean", async (t) => {
  const s = setup(t, [{ ...GOOD, sections: [{ ref: "experience:dev", bullets: ["b99"] }] }, GOOD]);
  const out = await s.run();
  assert.deepEqual(out.problems, []);
  assert.equal(s.calls.writer.length, 2);
  assert.equal(s.cv().experience[0].bullets.length, 2);
});

test("a summary naming a skill the base lacks is refused", async (t) => {
  const s = setup(t, [{ ...GOOD, summary: "Engineer who runs Kubernetes clusters and builds Python tools." }]);
  assert.ok((await s.run()).problems.some((p) => /Kubernetes/.test(p)));
});

test("a skill in the profile but not in the approved base cannot be claimed either", async (t) => {
  const s = setup(t, [{ ...GOOD, summary: "Engineer who manages infrastructure with Terraform." }]);
  assert.ok((await s.run()).problems.some((p) => /Terraform/.test(p)));
});

test("a summary with a number, an employer or a web address the base does not hold is refused", async (t) => {
  const number = setup(t, [{ ...GOOD, summary: "Engineer who cut costs by 63 percent." }]);
  assert.ok((await number.run()).problems.some((p) => /63/.test(p)));
  const link = setup(t, [{ ...GOOD, summary: "Engineer, see https://alex.example for work." }]);
  assert.ok((await link.run()).problems.some((p) => /alex\.example/.test(p)));
  const other = setup(t, [{ ...GOOD, summary: "Engineer formerly at Globex Corp." }]);
  assert.ok((await other.run()).problems.some((p) => /Globex/.test(p)), "an employer the profile has but the base leaves out");
  const inLetter = setup(t, [withLetter(["I worked at Northwind Logistics GmbH and at Globex Corp."])]);
  assert.ok((await inLetter.run()).problems.some((p) => /Globex/.test(p)));
});

test("a base's skill the writer lists appears in the skills section; one it lacks is left out", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run();
  const items = s.cv().sidebar.skills.flatMap((g: any) => g.items);
  assert.deepEqual(items, ["Docker", "Python"], "PyTorch is not in the base");
});

test("the CV prints the chosen skills in the base's groups, the group of the first choice first", async (t) => {
  const grouped = (skill_groups: { name: string; skills: string[] }[]): Base => ({ ...base, content: contentShape.parse({ ...base.content, skill_groups }) });
  const printed = async (b: Base, skills: string[]) => {
    const s = setup(t, [{ ...GOOD, skills }]);
    await s.run({ bases: [b] });
    return s.cv().sidebar.skills;
  };
  const whole = grouped([{ name: "Languages", skills: ["Python"] }, { name: "Backend and cloud", skills: ["FastAPI", "Docker"] }]);
  assert.deepEqual(await printed(whole, ["Docker", "Python", "FastAPI"]), [{ group: "Backend and cloud", items: ["Docker", "FastAPI"] }, { group: "Languages", items: ["Python"] }]);
  assert.deepEqual(await printed(whole, ["Python"]), [{ group: "Languages", items: ["Python"] }], "a skill that was not chosen, and its group, stay off");
  assert.deepEqual(await printed(grouped([{ name: "Languages", skills: ["Python"] }]), ["Docker", "Python"]), [{ group: "Languages", items: ["Python"] }, { group: "Other", items: ["Docker"] }], "one in no group is still printed, last");
  assert.deepEqual(await printed(base, ["Docker", "Python"]), [{ group: "Skills", items: ["Docker", "Python"] }], "a base without groups prints as before");
});

test("the writer sees the skills in their groups and is asked for the ones that fit", async (t) => {
  const b: Base = { ...base, content: contentShape.parse({ ...base.content, skill_groups: [{ name: "Languages", skills: ["Python"] }] }) };
  const s = setup(t, [GOOD]);
  await s.run({ bases: [b] });
  assert.match(s.calls.writer[0]!, /Skills, Languages: Python/);
  assert.match(s.calls.writer[0]!, /Skills, Other: FastAPI, Docker/);
  assert.match(s.calls.writer[0]!, /leave out/i);
});

test("the headline is the posting's title or one of the base's titles, nothing else", async (t) => {
  assert.deepEqual((await setup(t, [{ ...GOOD, headline: "AI Engineer" }]).run()).problems, [], "a target title of the base");
  assert.deepEqual((await setup(t, [{ ...GOOD, headline: "machine learning engineer" }]).run()).problems, [], "the posting's title, in any case");
  const made = setup(t, [{ ...GOOD, headline: "Principal Rocket Scientist" }]);
  assert.ok((await made.run()).problems.some((p) => /headline/i.test(p)));
});

test("keyword coverage is recorded: what the posting asks, and what the base backs", async (t) => {
  const out = await setup(t, [GOOD]).run();
  assert.deepEqual([...out.keywords.asked].sort(), ["Docker", "Kubernetes", "ML", "PyTorch", "Python"]);
  assert.deepEqual([...out.keywords.found].sort(), ["Docker", "Python"]);
});

test("the base is chosen among those that fit the posting; an id off the shortlist is refused", async (t) => {
  const sales: Base = { ...base, id: "sales", family: "Sales", titles: ["Account Executive"], content: contentShape.parse({ headline: "Sales", skills: ["CRM"] }) };
  const s = setup(t, [GOOD]);
  const out = await s.run({ bases: [sales, base] });
  assert.equal(out.base, "ai-engineer");
  assert.ok(!/id: sales|"sales"/.test(s.calls.writer[0]!) || s.calls.writer[0]!.indexOf("ai-engineer") < s.calls.writer[0]!.indexOf("sales"), "the closer base is listed first");
  const wrong = setup(t, [{ ...GOOD, base: "nonexistent" }]);
  assert.ok((await wrong.run({ bases: [sales, base] })).problems.some((p) => /nonexistent/.test(p)));
  const only = setup(t, [{ ...GOOD, base: undefined }]);
  assert.deepEqual((await only.run()).problems, [], "with one base there is nothing to choose");
});

test("the logistics paragraph is written by code from the profile, with the right start date and hours", async (t) => {
  const s = setup(t, [GOOD]);
  const out = await s.run();
  const text = s.letter().body.blocks.map((b: any) => b.text).join("\n");
  assert.match(text, /12 January 2027/, "13 December plus 30 days of notice");
  assert.match(text, /20 hours/);
  assert.match(text, /September 2027/, "a student is available until the end of study");
  assert.match(out.letter ?? "", /12 January 2027/);
  assert.doesNotMatch(s.calls.writer[0]!, /Alex Muster, \+49/, "no contact details in the prompt");
  assert.match(s.calls.writer[0]!, /12 January 2027/, "the writer is shown the paragraph that is added");
});

test("a letter that gives another start date, other hours or another place is refused", async (t) => {
  const date = setup(t, [withLetter(["I can start on 22 December 2026."])]);
  assert.ok((await date.run()).problems.some((p) => /22 December 2026/.test(p)), "the start date");
  const hours = setup(t, [withLetter(["I can work 40 hours a week."])]);
  assert.ok((await hours.run()).problems.some((p) => /40/.test(p)), "the hours");
  const place = setup(t, [withLetter(["I am happy to relocate to Berlin."])]);
  assert.ok((await place.run()).problems.some((p) => /relocat/i.test(p)), "the profile does not relocate");
  const permit = setup(t, [withLetter(["I hold a blue card and need no sponsorship."])]);
  assert.ok((await permit.run()).problems.some((p) => /permit|sponsor|blue card/i.test(p)), "the permit");
});

test("a full-time claim for a part-time profile is refused, in English and in German", async (t) => {
  const en = setup(t, [withLetter(["I can start full-time right away."])]);
  assert.ok((await en.run()).problems.some((p) => /full-time/i.test(p)));
  const de = setup(t, [{ ...withLetter(["Ich kann sofort in Vollzeit beginnen."]), letter: { salutation: "Sehr geehrte Damen und Herren,", paragraphs: ["Ich kann sofort in Vollzeit beginnen."], closing: "Mit freundlichen Grüßen" } }]);
  assert.ok((await de.run({ letter: "de" })).problems.some((p) => /vollzeit/i.test(p)));
});

test("a sentence that frames a real gap with the profile's own dates is allowed", async (t) => {
  const s = setup(t, [withLetter(["My availability ends in September 2027, so I would focus on one clear project."])]);
  assert.deepEqual((await s.run()).problems, []);
});

test("a letter with stock phrases, an unknown number or a web address is refused", async (t) => {
  const s = setup(t, [withLetter(["I am passionate about ML, as my 12 years show, see https://alex.example"])]);
  const problems = (await s.run()).problems.join("\n");
  assert.match(problems, /passionate/);
  assert.match(problems, /12/);
  assert.match(problems, /alex\.example/);
});

test("a letter that claims a posting tool the base lacks is refused", async (t) => {
  const s = setup(t, [withLetter(["I deployed models with Kubernetes in production."])]);
  assert.ok((await s.run()).problems.some((p) => /Kubernetes/.test(p)));
});

test("the judge's problems are fixed by the one rewrite, and when they stay the job is held with them", async (t) => {
  const stays = setup(t, [GOOD], [{ problems: ["the summary says more than the base"] }]);
  const out = await stays.run();
  assert.equal(stays.calls.writer.length, 2);
  assert.match(stays.calls.writer[1]!, /the summary says more than the base/);
  assert.ok(out.problems.includes("the summary says more than the base"));
  const fixed = setup(t, [GOOD, GOOD], [{ problems: ["too long"] }, { problems: [] }]);
  assert.deepEqual((await fixed.run()).problems, []);
  assert.equal(fixed.calls.judge.length, 2);
});

test("a judge that cannot answer holds the job: nobody read it", async (t) => {
  const s = setup(t, [GOOD], ["not json"]);
  assert.ok((await s.run()).problems.some((p) => /nobody read it/.test(p)));
  assert.equal(s.calls.writer.length, 1, "the writer is not asked again: it cannot fix what nobody read");
});

test("the judge is shown the base and the posting, and is never the writer: separate asks", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run();
  assert.match(s.calls.judge[0]!, /Deployed the services with Docker/);
  assert.match(s.calls.judge[0]!, /Machine Learning Engineer/);
  assert.notEqual(s.calls.judge[0], s.calls.writer[0]);
});

test("an application with no letter writes only the CV", async (t) => {
  const s = setup(t, [{ ...GOOD, letter: null }]);
  const out = await s.run({ letter: null });
  assert.deepEqual(out.problems, []);
  assert.equal(out.letter, null);
});

const PERMIT_NOTE = "Study at Example University (Master's) permitted. Employment of up to 140 days a year permitted. Self-employment not permitted. The residence permit ends 14 days after the studies end.";
const ASKS_PERMIT = `${POSTING}\nPlease state your work permit status.`;
const withAvailability = (extra: Record<string, unknown>): Profile => profileShape.parse({ ...profile, availability: { ...profile.availability, ...extra } });
const paragraphOf = (s: ReturnType<typeof setup>): string => s.letter().body.blocks.map((b: any) => b.text).join("\n");

test("the work permit is stated only when the posting asks, and then by the short statement, never the whole note", async (t) => {
  const quiet = setup(t, [GOOD]);
  await quiet.run({ profile: withAvailability({ workPermit: PERMIT_NOTE, permitSummary: "I may work as a working student." }) });
  assert.doesNotMatch(paragraphOf(quiet), /permit|working student/i, "the posting does not ask");

  const asked = setup(t, [GOOD]);
  await asked.run({ posting: ASKS_PERMIT, profile: withAvailability({ workPermit: PERMIT_NOTE, permitSummary: "I may work as a working student." }) });
  assert.match(paragraphOf(asked), /I may work as a working student\./);
  assert.doesNotMatch(paragraphOf(asked), /Self-employment|residence permit ends/);
});

test("a long permit note is never pasted: with no short statement the letter says nothing of it and the gap is named", async (t) => {
  const s = setup(t, [GOOD]);
  const out = await s.run({ posting: ASKS_PERMIT, profile: withAvailability({ workPermit: PERMIT_NOTE, permitSummary: "" }) });
  assert.doesNotMatch(paragraphOf(s), /Self-employment|residence permit ends|Example University/);
  assert.match(s.calls.writer[0]!, /no short permit statement/i, "the writer is told what is missing");
  assert.ok(out.problems.length === 0 || !out.problems.some((p) => /Self-employment/.test(p)));
});

test("a short permit note is used as the statement when the posting asks", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run({ posting: ASKS_PERMIT });
  assert.match(paragraphOf(s), /EU citizen, no permit needed\./);
});

test("the place a person lives is the city, without the country that follows it", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run({ profile: profileShape.parse({ ...profile, about: { ...profile.about, city: "Hof, Germany" }, availability: { ...profile.availability, places: [] } }), facts: { city: "Berlin", workMode: "onsite" } });
  const text = paragraphOf(s);
  assert.match(text, /I live in Hof\./);
  assert.doesNotMatch(text, /Germany/);
});

test("language levels and units are not keywords the posting asks for", async (t) => {
  const posting = `${POSTING}\nGerman B2, English C1, uploads up to 20 MB, OWASP basics.`;
  const out = await setup(t, [GOOD]).run({ posting });
  for (const noise of ["B2", "C1", "MB"]) assert.ok(!out.keywords.asked.includes(noise), `${noise} is not a skill`);
  assert.ok(out.keywords.asked.includes("Python") && out.keywords.asked.includes("PyTorch"));
});

test("the judge is told to list only real problems, and an empty list when there are none", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run();
  assert.match(s.calls.judge[0]!, /only (?:the )?(?:real )?problems/i);
  assert.match(s.calls.judge[0]!, /empty list/i);
  assert.match(s.calls.judge[0]!, /never list[^.]*(?:accurate|fine|supported|not a problem)/i);
});

test("a judge that explains why a sentence is fine has listed no problem", async (t) => {
  const talk = [
    '"I can start on 12 January 2027.": the logistics block gives this, so it is supported and not listed.',
    '"I have not worked in security.": this is an accurate disclaimer; not a problem.',
    '"Built a tool": the CV says so; supported.',
  ];
  const s = setup(t, [GOOD], [{ problems: talk }]);
  const out = await s.run();
  assert.deepEqual(out.problems, []);
  assert.equal(s.calls.writer.length, 1, "no rewrite for a non-problem");
});

test("a problem given as a quote and a reason is kept, and a note beside it is not a problem", async (t) => {
  const s = setup(t, [GOOD, GOOD], [{ notes: "I read the letter twice.", problems: [{ quote: "Engineer who builds Python tools", why: "the base never says Python tools were built for dispatchers" }] }, { problems: [] }]);
  const out = await s.run();
  assert.match(s.calls.writer[1]!, /never says Python tools were built for dispatchers/);
  assert.deepEqual(out.problems, []);
});

test("a person who would relocate is never told, by a gap, that they do not", async (t) => {
  const ready = withAvailability({ willRelocate: true, places: [] });
  for (const workMode of ["hybrid", "onsite"]) {
    const s = setup(t, [GOOD]);
    await s.run({ profile: ready, facts: { city: "Berlin", workMode } });
    assert.doesNotMatch(s.calls.writer[0]!, /does not relocate/i, workMode);
    assert.match(paragraphOf(s), /relocate to Berlin/, `${workMode}: the paragraph says so`);
  }
  const stays = setup(t, [GOOD]);
  await stays.run({ profile: withAvailability({ willRelocate: false, places: [] }), facts: { city: "Berlin", workMode: "hybrid" } });
  assert.match(stays.calls.writer[0]!, /does not relocate/i);
});

test("the writer is told to keep tenses and qualifiers and to use no word of the prompt", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run();
  assert.match(s.calls.writer[0]!, /past tense/i, "an ended role is past");
  assert.match(s.calls.writer[0]!, /about|in testing|estimate/i, "qualifiers stay");
  assert.match(s.calls.writer[0]!, /daily|always|often/i, "no frequency the base does not give");
  assert.match(s.calls.writer[0]!, /never[^.]*(?:base|approved)/i, "no word of this prompt in the letter");
});

const RICH: Base = {
  ...base,
  content: contentShape.parse({
    ...base.content,
    education: [{ ref: "education:#0", degree: "B.Sc. Computer Science", school: "Example University", start: "2018-10", end: "2022-03", grade: "1.7" }],
    languages: [{ name: "German", level: "B2" }],
    certificates: [{ name: "Cloud Basics", issuer: "Example Academy", date: "2023-05" }],
  }),
};
const FULL: Profile = profileShape.parse({
  ...profile,
  about: { ...profile.about, email: "alex@example.com", phone: "+49 111 222" },
  certifications: [{ name: "Robotics Short Course", issuer: "Example Academy", date: "2024-02" }],
  projects: [...profile.projects, { id: "arm", title: "Sorting robot arm" }],
});

test("the writer is shown when each role ran, and the base's education, languages and certificates", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run({ bases: [RICH] });
  const seen = s.calls.writer[0]!;
  assert.match(seen, /Software Developer, Northwind Logistics GmbH \(2024-01 to now\)/);
  assert.match(seen, /B\.Sc\. Computer Science[\s\S]*1\.7/);
  assert.match(seen, /German B2/);
  assert.match(seen, /Cloud Basics/);
});

test("writer and judge are told what else the profile holds, and nothing of how to reach the candidate", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run({ profile: FULL });
  for (const seen of [s.calls.writer[0]!, s.calls.judge[0]!]) {
    assert.match(seen, /## Also true of the candidate[\s\S]*Terraform[\s\S]*/);
    assert.match(seen, /Robotics Short Course/);
    assert.match(seen, /Sorting robot arm/);
    assert.doesNotMatch(seen, /alex@example\.com|111 222|no permit needed/);
  }
});

test("a letter may name a skill the profile holds and the base leaves out", async (t) => {
  const s = setup(t, [withLetter([...GOOD.letter.paragraphs, "I have also worked with Terraform."])]);
  assert.deepEqual((await s.run()).problems, []);
});

const finishing: typeof profile = { ...profile, availability: { ...profile.availability, hoursSemester: 20, hoursBreaks: 40, fullTimeNow: true } };

test("a student who can take a full-time job now says so for a full-time posting, not the student hours", async (t) => {
  const { run } = setup(t, [withLetter(["I can start full-time right away."])]);
  const out = await run({ profile: finishing, facts: { roleType: "full-time", durationMonths: 24 } });
  assert.deepEqual(out.problems, []);
  assert.match(out.letter ?? "", /I can work full-time\./);
  assert.doesNotMatch(out.letter ?? "", /studies end|September 2027/, "the CV shows the degree's dates; the letter does not raise them");
  assert.doesNotMatch(out.letter ?? "", /hours a week|as a student until/);
});

test("the same student keeps the student hours for a working-student posting", async (t) => {
  const { run } = setup(t, [GOOD]);
  const out = await run({ profile: finishing, facts: { roleType: "working-student" } });
  assert.match(out.letter ?? "", /20 hours a week during term/);
  assert.doesNotMatch(out.letter ?? "", /full-time/i);
});

const GERMAN_LINES: Record<string, string> = {
  "AI engineer": "KI-Entwickler",
  "Builds tools that dispatchers use.": "Entwickelt Werkzeuge für die Disposition.",
  "Software Developer": "Softwareentwickler",
  Intern: "Praktikant",
  "Bike price tracker": "Preisvergleich für Fahrräder",
  [BULLET]: "Entwickelte ein Werkzeug, das Lieferscheine liest und das Versandformular ausfüllt.",
  "Cut manual entry time by 40 percent.": "Senkte den Aufwand für die manuelle Eingabe um 40 Prozent.",
  "Deployed the services with Docker.": "Stellte die Dienste mit Docker bereit.",
  "Built a bike price tracker in Python.": "Entwickelte einen Preisvergleich für Fahrräder in Python.",
  Nuremberg: "Nürnberg",
  Tools: "Werkzeuge",
  English: "Englisch",
  "Native speaker": "Muttersprache",
};
const inGerman = (over: Record<string, string | undefined> = {}): Base => ({
  ...base,
  content: contentShape.parse({
    ...base.content,
    skill_groups: [{ name: "Tools", skills: ["Python", "FastAPI", "Docker"] }],
    german: Object.entries({ ...GERMAN_LINES, ...over }).flatMap(([text, german]) => (german === undefined ? [] : [{ text, german }])),
  }),
});
const speaker: Profile = profileShape.parse({ ...profile, languages: [{ name: "English", level: "Native speaker" }] });
const GERMAN_ANSWER = { ...GOOD, summary: "Entwickelt Python-Werkzeuge mit Docker für die Disposition.", letter: { salutation: "Sehr geehrte Damen und Herren,", paragraphs: ["Ich habe ein Werkzeug entwickelt, das Lieferscheine liest."], closing: "Mit freundlichen Grüßen" } };

test("for a German posting every line of the CV is the approved German one", async (t) => {
  const s = setup(t, [GERMAN_ANSWER]);
  const out = await s.run({ bases: [inGerman()], profile: speaker, cvLang: "de", letter: "de", postingLang: "de" });
  assert.deepEqual(out.problems, []);
  const cv = s.cv();
  assert.equal(cv.meta.lang, "de");
  assert.deepEqual(cv.experience.map((e: any) => e.title), ["Softwareentwickler", "Praktikant"]);
  assert.deepEqual(cv.experience[0].bullets, ["Stellte die Dienste mit Docker bereit.", GERMAN_LINES[BULLET]]);
  assert.equal(cv.projects[0].name, "Preisvergleich für Fahrräder");
  assert.deepEqual(cv.languages, [{ language: "Englisch", display: "Muttersprache" }]);
  assert.deepEqual(cv.sidebar.skills, [{ group: "Werkzeuge", items: ["Docker", "Python"] }], "a skill keeps its name");
  assert.equal(cv.contact.location, "Nürnberg");
  assert.match(s.calls.writer[0]!, /summary in German/i);
  assert.match(s.calls.judge[0]!, /Stellte die Dienste mit Docker bereit/, "the judge reads the approved German lines");
});

test("without a whole German version the CV is all English, never half of each", async (t) => {
  for (const b of [base, inGerman({ [BULLET]: undefined })]) {
    const s = setup(t, [{ ...GERMAN_ANSWER, summary: GOOD.summary }]);
    await s.run({ bases: [b], profile: speaker, cvLang: "de", letter: "de", postingLang: "de" });
    const cv = s.cv();
    assert.equal(cv.meta.lang, "en");
    assert.equal(cv.experience[0].bullets[1], BULLET);
    assert.match(s.calls.writer[0]!, /summary in English/i);
    assert.equal(s.letter().meta.lang, "de", "the letter stays in the posting's language");
  }
});

test("an English posting is not touched by the German version", async (t) => {
  const s = setup(t, [GOOD]);
  await s.run({ bases: [inGerman()] });
  assert.equal(s.cv().meta.lang, "en");
  assert.equal(s.cv().experience[0].bullets[1], BULLET);
  assert.doesNotMatch(s.calls.writer[0]!, /Lieferscheine/);
});

test("the marker a posting's title carries for every gender is not printed on the CV", async (t) => {
  for (const mark of ["(m/w/d)", "(f/m/x)", "(all genders)", "[w|m|d]"]) {
    const s = setup(t, [{ ...GOOD, headline: `Machine Learning Engineer ${mark}` }]);
    const out = await s.run({ postingTitle: `Machine Learning Engineer ${mark}` });
    assert.deepEqual(out.problems, []);
    assert.equal(s.cv().headline, "Machine Learning Engineer");
  }
  const kept = setup(t, [{ ...GOOD, headline: "Machine Learning Engineer (Python)" }]);
  await kept.run({ postingTitle: "Machine Learning Engineer (Python)" });
  assert.equal(kept.cv().headline, "Machine Learning Engineer (Python)");
});
