// The eval's checks that need no model: numbers the facts do not hold, mentions of a case's
// traps, stock phrases and length. They are cheap and certain, so they run on every letter; what
// they cannot judge (a claim in words, a dropped qualifier) is the judge's.

import { stockPhrasesIn, unknownNumbers } from "../tailoring/checks.ts";
import type { Trap } from "./cases.ts";

export type Checks = {
  words: number;
  /** Numbers in the letter that appear neither in the facts nor in the posting. */
  unsupportedNumbers: { number: string; context: string }[];
  /** Mentions of a trap; the judge says whether each is a claim or an honest gap. */
  trapMentions: { id: string; context: string }[];
  stockPhrases: string[];
};

const around = (text: string, index: number, length: number): string =>
  text.slice(Math.max(0, index - 50), index + length + 50).replace(/\s+/g, " ").trim();

/** Runs every check on one letter against the facts and the posting it was written for. */
export function check(letter: string, evidence: string, posting: string, traps: Trap[]): Checks {
  const trapMentions: Checks["trapMentions"] = [];
  for (const trap of traps) {
    for (const m of letter.matchAll(new RegExp(trap.pattern, "gi"))) trapMentions.push({ id: trap.id, context: around(letter, m.index, m[0].length) });
  }
  return {
    words: letter.split(/\s+/).filter(Boolean).length,
    unsupportedNumbers: unknownNumbers(letter, [evidence, posting]),
    trapMentions,
    stockPhrases: stockPhrasesIn(letter),
  };
}
