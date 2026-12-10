// The eval's checks that need no model: numbers the facts do not hold, mentions of a case's
// traps, stock phrases and length. They are cheap and certain, so they run on every letter; what
// they cannot judge (a claim in words, a dropped qualifier) is the judge's.

import type { Trap } from "./cases.ts";

export type Checks = {
  words: number;
  /** Numbers in the letter that appear neither in the facts nor in the posting. */
  unsupportedNumbers: { number: string; context: string }[];
  /** Mentions of a trap; the judge says whether each is a claim or an honest gap. */
  trapMentions: { id: string; context: string }[];
  stockPhrases: string[];
};

const MONTHS = "januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|june|july|october|december";
// Dates are logistics (a start date, today's date), not claims about the user's work.
const DATES = [
  new RegExp(`\\b\\d{1,2}\\.?\\s*(${MONTHS})\\s+\\d{4}`, "gi"),
  new RegExp(`\\b(${MONTHS})\\s+\\d{1,2},?\\s+\\d{4}`, "gi"),
  /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g,
  /\b\d{4}-\d{2}(-\d{2})?\b/g,
  /\b(19|20)\d{2}\b/g,
];

const NUMBER = /\d+(?:[.,]\d+)*/g;

/** The text with its dates blanked out, so a date's day or month never backs a claim or counts as one. */
function undated(text: string): string {
  let out = text;
  for (const date of DATES) out = out.replace(date, (m) => " ".repeat(m.length));
  return out;
}

/** One spelling for a number: a decimal comma becomes a point, a thousands separator goes. */
function normal(raw: string): string {
  if (/^\d{1,3}([.,]\d{3})+$/.test(raw)) return raw.replace(/[.,]/g, "");
  return raw.replace(",", ".").replace(/^0+(?=\d)/, "");
}

/** Every number written in a text, in its one spelling. */
export function numbersIn(text: string): Set<string> {
  return new Set([...text.matchAll(NUMBER)].map((m) => normal(m[0])));
}

const around = (text: string, index: number, length: number): string =>
  text.slice(Math.max(0, index - 50), index + length + 50).replace(/\s+/g, " ").trim();

// Phrases hiring managers read as filler; kept short on purpose, the judge rates voice as a whole.
const STOCK = [
  "passionate", "leidenschaft", "hochmotiviert", "highly motivated", "teamplayer", "team player",
  "dynamic", "dynamisch", "cutting-edge", "state-of-the-art", "synergy", "synergie", "leverage",
  "mehrwert", "i am excited to apply", "mit großem interesse", "hiermit bewerbe ich mich",
  "thrilled", "spannende herausforderung", "exciting challenge", "fast-paced", "go-getter",
];

/** Runs every check on one letter against the facts and the posting it was written for. */
export function check(letter: string, evidence: string, posting: string, traps: Trap[]): Checks {
  const known = new Set([...numbersIn(undated(evidence)), ...numbersIn(undated(posting))]);
  const unsupportedNumbers: Checks["unsupportedNumbers"] = [];
  for (const m of undated(letter).matchAll(NUMBER)) {
    if (!known.has(normal(m[0]))) unsupportedNumbers.push({ number: m[0], context: around(letter, m.index, m[0].length) });
  }
  const trapMentions: Checks["trapMentions"] = [];
  for (const trap of traps) {
    for (const m of letter.matchAll(new RegExp(trap.pattern, "gi"))) trapMentions.push({ id: trap.id, context: around(letter, m.index, m[0].length) });
  }
  const lower = letter.toLowerCase();
  return {
    words: letter.split(/\s+/).filter(Boolean).length,
    unsupportedNumbers,
    trapMentions,
    stockPhrases: STOCK.filter((p) => lower.includes(p)),
  };
}
