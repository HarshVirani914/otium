// Moving story cards into the evidence store: the proposals an agent makes from a card, the
// check that a proposal loses nothing of it, and the user's decision. Owns the proposals
// table; a story is written only by the evidence store, and no card is ever changed.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { parse } from "yaml";
import { z } from "zod";

import { errorMessage } from "../util/error.ts";
import { appendEvent } from "./events.ts";
import { checkStory, listStories, saveStory, storyShape, type Story } from "./evidence.ts";
import { factOf, listFacts } from "./facts.ts";
import { Refusal } from "./refusal.ts";
import type { Change } from "./runs.ts";

const cardPath = (id: string): string => `stories/${id}.yml`;

export const proposalShape = z.strictObject({ proposal: z.number().int(), story: storyShape, who: z.string(), at: z.string() });

export const sentenceShape = z.strictObject({ id: z.string(), angles: z.array(z.string()), en: z.string(), de: z.string() });

export const cardLineShape = z.strictObject({
  id: z.string(),
  state: z.enum(["not_moved", "proposed", "moved"]),
});

export const cardMoveShape = z.strictObject({
  ...cardLineShape.shape,
  /** The card's text, as its newest approved version has it. */
  card: z.string(),
  library: z.array(sentenceShape),
  proposal: proposalShape.nullable(),
  /** Why the user turned the last proposal down; null unless the last one was rejected. */
  rejected: z.string().nullable(),
});

type Row = { proposal: number; story: string; body: string; who: string; at: string; state: "pending" | "approved" | "rejected" | "replaced"; why: string };

const newest = (db: DatabaseSync, id: string): Row | undefined => db.prepare("SELECT * FROM core_story_proposals WHERE story = ? ORDER BY proposal DESC LIMIT 1").get(id) as Row | undefined;

const cards = (db: DatabaseSync): string[] => listFacts(db).flatMap((f) => /^stories\/(.+)\.yml$/.exec(f.path)?.[1] ?? []);

function cardText(db: DatabaseSync, id: string): string {
  if (!cards(db).includes(id)) throw new Refusal(`No story card is kept as ${id}.`);
  return factOf(db, cardPath(id)).content;
}

const moved = (db: DatabaseSync): Set<string> => new Set(listStories(db).map((s) => s.id));

const stateOf = (db: DatabaseSync, id: string, inStore: Set<string>): z.infer<typeof cardLineShape>["state"] =>
  inStore.has(id) ? "moved" : newest(db, id)?.state === "pending" ? "proposed" : "not_moved";

/** Every story card the user keeps, and whether its story is in the evidence store yet. */
export function cardMoves(db: DatabaseSync): z.infer<typeof cardLineShape>[] {
  const inStore = moved(db);
  return cards(db).map((id) => ({ id, state: stateOf(db, id, inStore) }));
}

/** The library's sentences about one card: its bullets and every letter block that names it or cites it. */
function sentences(libraryDir: string, id: string): z.infer<typeof sentenceShape>[] {
  const load = (name: string): Record<string, unknown> => {
    const file = join(libraryDir, name);
    if (!existsSync(file)) return {};
    try {
      return (parse(readFileSync(file, "utf8")) ?? {}) as Record<string, unknown>;
    } catch (error) {
      throw new Refusal(`library/${name} is not valid YAML: ${errorMessage(error)}`);
    }
  };
  const items = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((v) => typeof v === "object" && v !== null) : []);
  const about = (item: Record<string, unknown>): boolean => item["story"] === id || (Array.isArray(item["sources"]) && item["sources"].some((s) => String(s).split("#")[0] === cardPath(id)));
  const found = [...items(load(join("bullets", `${id}.yml`))["bullets"]), ...Object.values(load("cover-letter-blocks.yml")).flatMap(items).filter(about)];
  return found.map((item) => ({
    id: String(item["id"] ?? ""),
    angles: Array.isArray(item["angles"]) ? item["angles"].map(String) : [],
    en: String(item["en"] ?? ""),
    de: String(item["de"] ?? ""),
  }));
}

/** One card beside the proposal waiting for it; refused when no such card is kept. */
export function cardMoveOf(db: DatabaseSync, libraryDir: string, id: string): z.infer<typeof cardMoveShape> {
  const card = cardText(db, id);
  const last = newest(db, id);
  const state = stateOf(db, id, moved(db));
  return {
    id,
    state,
    card,
    library: sentences(libraryDir, id),
    proposal: state === "proposed" && last ? { proposal: last.proposal, story: storyShape.parse(JSON.parse(last.body)), who: last.who, at: last.at } : null,
    rejected: state === "not_moved" && last?.state === "rejected" ? last.why : null,
  };
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
/** Words that make a number less exact, so they must stay with it. Not "over" or "under", which mostly mean something else ("retrieval over 200 articles"). */
const BEFORE_NUMBER = /(?:\b(about|around|roughly|approximately|nearly|almost|up to|at least|more than|less than)\s+|(~)\s*)(\d+(?:[.,]\d+)*)/gi;
/** Words that say a piece of work was shared or unfinished. */
const HEDGES = ["co-developed", "co-built", "co-authored", "helped", "contributed", "assisted", "solo", "early version", "early stage", "prototype", "proof of concept", "pilot", "beta", "in testing", "in development", "in progress", "not yet"];
/** Card fields that are not claims: the story's head keeps them, and the absence list is compared item by item. */
const HEAD = new Set(["id", "kind", "dates", "for_whom", "role", "confirmed", "facts_i_must_not_claim"]);

const texts = (value: unknown): string[] => (typeof value === "object" && value !== null ? Object.values(value).flatMap(texts) : value === null || value === undefined ? [] : [String(value)]);

const plain = (text: string): string => text.toLowerCase().replaceAll(/\s+/g, " ").trim();

const hasWords = (text: string, words: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${words.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(text);

/**
 * What of the card the story does not carry: a number found in no fact's text or number value,
 * a qualifier that went missing, or an item of facts_i_must_not_claim not in the absence list.
 */
function lost(card: string, story: Story): string[] {
  const doc = (parse(card) ?? {}) as Record<string, unknown>;
  const claims = Object.entries(doc).flatMap(([key, value]) => (HEAD.has(key) ? [] : texts(value)));
  const said = claims.map(plain).join("\n");
  const facts = story.facts.map((f) => plain([f.says, f.number?.value ?? "", ...f.tools, ...f.qualifiers].join("\n")));
  const numbers = new Set(facts.flatMap((f) => f.match(NUMBER) ?? []));

  const missing = [...new Set(said.match(NUMBER) ?? [])].filter((n) => !numbers.has(n)).map((n) => `the number ${n}`);
  for (const [, word, tilde, number] of said.matchAll(BEFORE_NUMBER)) {
    const hedge = (word ?? tilde)!;
    const kept = facts.some((f) => f.match(NUMBER)?.includes(number!) === true && (tilde ? f.includes(tilde) || hasWords(f, "about") : hasWords(f, hedge)));
    if (numbers.has(number!) && !kept) missing.push(`the qualifier “${hedge}” on ${number}`);
  }
  const listed = Array.isArray(doc["qualifiers"]) ? doc["qualifiers"].flatMap(texts).map(plain) : [];
  for (const q of new Set([...HEDGES.filter((h) => hasWords(said, h)), ...listed])) {
    if (!facts.some((f) => f.includes(q))) missing.push(`the qualifier “${q}”`);
  }
  const absences = new Set(story.absences.map(plain));
  const claimed = doc["facts_i_must_not_claim"];
  for (const item of (Array.isArray(claimed) ? claimed : claimed ? [claimed] : []).flatMap(texts)) {
    if (!absences.has(plain(item))) missing.push(`the absence item “${item.trim()}”`);
  }
  return [...new Set(missing)];
}

function keepsAll(db: DatabaseSync, story: Story): void {
  const missing = lost(cardText(db, story.id), story);
  if (missing.length > 0) throw new Refusal(`The proposal loses part of the card ${story.id}. Missing: ${missing.join("; ")}.`);
}

const event = (c: Change, id: string, kind: string, from: string | null, to: string, reason: string): void =>
  appendEvent(c.db, { subject: { kind: "story", id }, kind, who: c.who, reason, change: { from, to }, at: c.at });

const decide = (c: Change, proposal: number, state: Row["state"], why = ""): void => {
  c.db.prepare("UPDATE core_story_proposals SET state = ?, why = ?, decided_at = ? WHERE proposal = ?").run(state, why, c.at, proposal);
};

/** Keeps a story proposed from a card until the user decides, replacing one already waiting; refused when it loses part of the card. */
export function proposeStory(c: Change, story: Story): { proposal: number } {
  keepsAll(c.db, story);
  if (moved(c.db).has(story.id)) throw new Refusal(`The story ${story.id} is in the evidence store already; only the user changes it.`);
  checkStory(story);
  const waiting = newest(c.db, story.id);
  if (waiting?.state === "pending") decide(c, waiting.proposal, "replaced");
  const { lastInsertRowid } = c.db.prepare("INSERT INTO core_story_proposals (story, body, who, at, state, why) VALUES (?, ?, ?, ?, 'pending', '')").run(story.id, JSON.stringify(story), c.who, c.at);
  event(c, story.id, "story_proposed", null, "proposed", c.reason);
  return { proposal: Number(lastInsertRowid) };
}

function waitingProposal(db: DatabaseSync, proposal: number): Row {
  const row = db.prepare("SELECT * FROM core_story_proposals WHERE proposal = ?").get(proposal) as Row | undefined;
  if (!row) throw new Refusal(`There is no proposal ${proposal}.`);
  if (row.state === "replaced") throw new Refusal(`The proposal ${proposal} was replaced by a newer one. Look at that one.`);
  if (row.state !== "pending") throw new Refusal(`The proposal ${proposal} was ${row.state} already.`);
  return row;
}

/** Approves a waiting proposal as the story's first version; refused when the card has since gained something it does not carry. */
export function approveProposal(c: Change, proposal: number): string {
  const story = storyShape.parse(JSON.parse(waitingProposal(c.db, proposal).body));
  keepsAll(c.db, story);
  saveStory(c, story, 0, "moved from the story card");
  decide(c, proposal, "approved");
  return story.id;
}

/** Turns a waiting proposal down; the card stays as it is. */
export function rejectProposal(c: Change, proposal: number, why: string): void {
  const { story } = waitingProposal(c.db, proposal);
  decide(c, proposal, "rejected", why);
  event(c, story, "story_proposal_rejected", "proposed", "rejected", why || c.reason);
}
