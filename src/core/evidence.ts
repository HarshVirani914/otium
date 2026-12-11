// The evidence store: each story as atomic facts with ids, their qualifiers, the facets that
// tell it and the claims it must never make, kept as versions only the user approves. Owns
// those tables, the files an export writes and the evidence strength of the profile's skills.
// Tailoring does not read it: it still reads the story cards (see facts.ts).

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { parse, stringify } from "yaml";
import { z } from "zod";

import { skillForms } from "../discovery/scoring.ts";
import { errorMessage } from "../util/error.ts";
import { appendEvent } from "./events.ts";
import { factOf, listFacts, PROFILE } from "./facts.ts";
import { Refusal } from "./refusal.ts";
import type { Change } from "./runs.ts";

/** Where the story files of an export are, inside the folder given. */
const FOLDER = "evidence";

const slug = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, "letters, digits, dots, dashes and underscores");
const line = z.string().trim().min(1).max(300);

const numberShape = z.strictObject({
  value: line.describe('The number as it may be written, for example "40" or "about 30".'),
  meaning: line,
  basis: z.enum(["measured", "estimate"]),
  source: z.string().trim().max(300).describe('Where the number comes from; "" when that is not known.'),
});

const factShape = z.strictObject({
  id: slug.describe("Kept for good: a later version of the story names the same fact by the same id."),
  says: z.string().trim().min(1).max(2000).describe("One thing that is true, in English."),
  kind: z.enum(["action", "tool", "number", "outcome", "constraint", "lesson"]),
  tools: z.array(line).max(50).default([]),
  qualifiers: z.array(line).max(20).default([]).describe('What must be said word for word with the fact so it does not overstate the work, for example "co-developed" or "in testing". Not emphasis, description or sources.'),
  number: numberShape.optional().describe("For a fact of kind number, and only for one."),
});

export const storyShape = z.strictObject({
  id: slug,
  kind: z.enum(["job", "project", "study"]),
  for_whom: line,
  dates: line,
  role: z.string().trim().max(300),
  team: z.enum(["alone", "with_others"]),
  facts: z.array(factShape).min(1).max(200),
  facets: z.array(z.strictObject({ name: line, facts: z.array(slug).min(1) })).max(50).default([]).describe("The ways the story can be told, each naming the facts it rests on."),
  absences: z.array(line).max(100).default([]).describe("What must never be claimed about this story."),
});
export type Story = z.output<typeof storyShape>;

const versionShape = z.strictObject({ version: z.number().int(), at: z.string(), who: z.string(), note: z.string() });

export const storyLineShape = z.strictObject({
  ...storyShape.pick({ id: true, kind: true, for_whom: true, dates: true, role: true, team: true }).shape,
  ...versionShape.shape,
});

export const storyDetailShape = z.strictObject({
  story: storyShape,
  ...versionShape.shape,
  /** Every version, the newest first. */
  versions: z.array(versionShape),
});

export const skillShape = z.strictObject({
  group: z.string(),
  skill: z.string(),
  evidence: z.enum(["backed", "listed_only"]),
  facts: z.array(z.strictObject({ story: z.string(), fact: z.string() })),
});

type Version = z.infer<typeof versionShape>;
type Row = Record<string, string | number | null>;

const versionsOf = (db: DatabaseSync, id: string): Version[] =>
  (db.prepare("SELECT version, at, who, note FROM core_stories WHERE story = ? ORDER BY version DESC").all(id) as Version[]).map((v) => ({ ...v }));

const ids = (db: DatabaseSync): string[] => (db.prepare("SELECT DISTINCT story FROM core_stories ORDER BY story").all() as { story: string }[]).map((r) => r.story);

/** One version of a story, put together from its rows; the version must exist. */
function load(db: DatabaseSync, id: string, version: number): Story {
  const rows = (table: string): Row[] => db.prepare(`SELECT * FROM ${table} WHERE story = ? AND version = ? ORDER BY position`).all(id, version) as Row[];
  const head = db.prepare("SELECT * FROM core_stories WHERE story = ? AND version = ?").get(id, version) as Row;
  const qualifiers = rows("core_story_qualifiers");
  return storyShape.parse({
    id,
    kind: head["kind"],
    for_whom: head["for_whom"],
    dates: head["dates"],
    role: head["role"],
    team: head["team"],
    facts: rows("core_story_facts").map((f) => ({
      id: f["fact"],
      says: f["says"],
      kind: f["kind"],
      tools: JSON.parse(String(f["tools"])),
      qualifiers: qualifiers.filter((q) => q["fact"] === f["fact"]).map((q) => q["qualifier"]),
      ...(f["number_value"] === null ? {} : { number: { value: f["number_value"], meaning: f["number_meaning"], basis: f["number_basis"], source: f["number_source"] } }),
    })),
    facets: rows("core_story_facets").map((f) => ({ name: f["name"], facts: JSON.parse(String(f["facts"])) })),
    absences: rows("core_story_absences").map((a) => a["claim"]),
  });
}

/** The newest version of every story, by id. */
export function listStories(db: DatabaseSync): z.infer<typeof storyLineShape>[] {
  return ids(db).map((id) => {
    const [newest] = versionsOf(db, id) as [Version];
    const { kind, for_whom, dates, role, team } = load(db, id, newest.version);
    return { id, kind, for_whom, dates, role, team, ...newest };
  });
}

/** One version of a story, by default the newest; refused when there is none. */
export function storyOf(db: DatabaseSync, id: string, version?: number): z.infer<typeof storyDetailShape> {
  const versions = versionsOf(db, id);
  const found = version === undefined ? versions[0] : versions.find((v) => v.version === version);
  if (!found) throw new Refusal(versions.length === 0 ? `No story is kept as ${id}.` : `The story ${id} has no version ${version}.`);
  return { story: load(db, id, found.version), ...found, versions };
}

const twice = (values: string[]): string | undefined => values.find((v, i) => values.indexOf(v) !== i);

/** Refuses a story whose parts do not fit together, which its shape alone cannot tell. */
export function checkStory(story: Story): void {
  const facts = story.facts.map((f) => f.id);
  const fact = twice(facts);
  if (fact !== undefined) throw new Refusal(`Two facts of the story ${story.id} have the id ${fact}.`);
  const facet = twice(story.facets.map((f) => f.name));
  if (facet !== undefined) throw new Refusal(`Two facets of the story ${story.id} are called ${facet}.`);
  for (const { name, facts: named } of story.facets) {
    const missing = named.find((id) => !facts.includes(id));
    if (missing !== undefined) throw new Refusal(`The facet ${name} names a fact the story ${story.id} does not hold: ${missing}.`);
  }
  for (const f of story.facts) {
    if (f.kind === "number" && !f.number) throw new Refusal(`The fact ${f.id} is a number, so it needs the number's value, meaning, basis and source.`);
    if (f.kind !== "number" && f.number) throw new Refusal(`The fact ${f.id} has a number but is of kind ${f.kind}.`);
  }
}

function add(c: Change, story: Story, note: string): number {
  const version = (versionsOf(c.db, story.id)[0]?.version ?? 0) + 1;
  const key = [story.id, version] as const;
  c.db
    .prepare("INSERT INTO core_stories (story, version, kind, for_whom, dates, role, team, who, note, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(...key, story.kind, story.for_whom, story.dates, story.role, story.team, c.who, note, c.at);
  const fact = c.db.prepare("INSERT INTO core_story_facts (story, version, position, fact, says, kind, tools, number_value, number_meaning, number_basis, number_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const qualifier = c.db.prepare("INSERT INTO core_story_qualifiers (story, version, fact, position, qualifier) VALUES (?, ?, ?, ?, ?)");
  story.facts.forEach((f, i) => {
    fact.run(...key, i, f.id, f.says, f.kind, JSON.stringify(f.tools), f.number?.value ?? null, f.number?.meaning ?? null, f.number?.basis ?? null, f.number?.source ?? null);
    f.qualifiers.forEach((q, j) => qualifier.run(...key, f.id, j, q));
  });
  const facet = c.db.prepare("INSERT INTO core_story_facets (story, version, position, name, facts) VALUES (?, ?, ?, ?, ?)");
  story.facets.forEach((f, i) => facet.run(...key, i, f.name, JSON.stringify(f.facts)));
  const absence = c.db.prepare("INSERT INTO core_story_absences (story, version, position, claim) VALUES (?, ?, ?, ?)");
  story.absences.forEach((claim, i) => absence.run(...key, i, claim));
  appendEvent(c.db, { subject: { kind: "story", id: story.id }, kind: "story_approved", who: c.who, reason: note || c.reason, change: { from: version === 1 ? null : `version ${version - 1}`, to: `version ${version}` }, at: c.at });
  return version;
}

/** Approves a new version of a story; refused when its parts do not fit or it moved on from `basedOn` (0 for a new one). */
export function saveStory(c: Change, story: Story, basedOn: number, note: string): number {
  checkStory(story);
  const version = versionsOf(c.db, story.id)[0]?.version ?? 0;
  if (version !== basedOn) throw new Refusal(`The story ${story.id} is at version ${version}, not ${basedOn}. Read it again and redo your change.`);
  // Both went through the same shape, so their fields are in the same order.
  if (version > 0 && JSON.stringify(load(c.db, story.id, version)) === JSON.stringify(story)) throw new Refusal(`The story ${story.id} already says that.`);
  return add(c, story, note);
}

function absolute(folder: string | undefined, dataDir: string): string {
  if (folder !== undefined && !isAbsolute(folder)) throw new Refusal(`Give the folder as an absolute path, not ${folder}.`);
  return folder ?? resolve(dataDir);
}

/** Reads a story file; refused, naming the file, when it is not a story. */
function read(from: string, name: string): Story {
  const path = `${FOLDER}/${name}`;
  let doc: unknown;
  try {
    doc = parse(readFileSync(join(from, path), "utf8"));
  } catch (error) {
    throw new Refusal(`${path} is not valid YAML: ${errorMessage(error)}`);
  }
  const story = storyShape.safeParse(doc);
  if (!story.success) throw new Refusal(`${path}: ${story.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`).join("; ")}`);
  if (`${story.data.id}.yml` !== name) throw new Refusal(`${path} holds the story ${story.data.id}, so it must be called ${story.data.id}.yml.`);
  checkStory(story.data);
  return story.data;
}

/** Seeds an empty store from a folder's evidence/*.yml, by default the user data directory's; one unreadable file refuses them all. */
export function importStories(c: Change, dataDir: string, folder: string | undefined): { added: string[] } {
  const from = absolute(folder, dataDir);
  if (ids(c.db).length > 0) throw new Refusal("Stories are kept already. An import fills an empty database.");
  const dir = join(from, FOLDER);
  const names = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".yml")).sort() : [];
  if (names.length === 0) throw new Refusal(`There is no story to import under ${dir}.`);
  const stories = names.map((name) => read(from, name));
  for (const story of stories) add(c, story, "imported from the file");
  return { added: stories.map((s) => s.id) };
}

/** Writes the newest version of every story to a folder's evidence/*.yml, by default in the user data directory; a file it replaces is kept beside it. */
export function exportStories(c: Change, dataDir: string, folder: string | undefined): { folder: string; written: string[]; backups: string[] } {
  const into = absolute(folder, dataDir);
  const lines = listStories(c.db);
  if (lines.length === 0) throw new Refusal("No story is kept yet, so there is nothing to export.");
  const written: string[] = [];
  const backups: string[] = [];
  for (const { id, version } of lines) {
    const path = `${FOLDER}/${id}.yml`;
    const target = join(into, path);
    const content = stringify(load(c.db, id, version), { lineWidth: 0 });
    const there = existsSync(target) ? readFileSync(target, "utf8") : null;
    if (there === content) continue;
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    if (there !== null) {
      const backup = `${target}.before-export-${c.at.replaceAll(":", "-")}`;
      copyFileSync(target, backup);
      backups.push(backup);
    }
    writeFileSync(target, content, { mode: 0o600 });
    written.push(path);
  }
  appendEvent(c.db, { subject: { kind: "story", id: "export" }, kind: "stories_exported", who: c.who, reason: c.reason, change: { from: null, to: `${written.length} files into ${into}` }, at: c.at });
  return { folder: into, written, backups };
}

/** Every skill of the approved profile, backed when a fact of a story's newest version names it as a tool; refused without a profile. */
export function skillsWithEvidence(db: DatabaseSync): z.infer<typeof skillShape>[] {
  if (!listFacts(db).some((f) => f.path === PROFILE)) throw new Refusal("No profile is kept yet, so there are no skills to report.");
  const named = listStories(db).flatMap(({ id, version }) => load(db, id, version).facts.map((f) => ({ story: id, fact: f.id, forms: new Set(f.tools.flatMap(skillForms)) })));
  const groups = (parse(factOf(db, PROFILE).content) as { skills?: Record<string, unknown> }).skills ?? {};
  return Object.entries(groups).flatMap(([group, list]) =>
    (Array.isArray(list) ? list : [])
      .filter((skill): skill is string => typeof skill === "string")
      .map((skill) => {
        const forms = skillForms(skill);
        const facts = named.filter((n) => forms.some((f) => n.forms.has(f))).map(({ story, fact }) => ({ story, fact }));
        return { group, skill, evidence: facts.length > 0 ? ("backed" as const) : ("listed_only" as const), facts };
      }),
  );
}
