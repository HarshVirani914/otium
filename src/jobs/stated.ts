// What a posting states in its own words, for every module that reads one: its work mode, language,
// weekly hours and duration. A fact that is not stated is null and never guessed. The German asked
// for is german.ts's, the kind of job terms.ts's.

import type { LANGUAGES, WORK_MODES } from "./terms.ts";

/** The work mode a place or title names, or null. */
export function workModeIn(where: string): (typeof WORK_MODES)[number] | null {
  if (/\bhybrid\b/i.test(where)) return "hybrid";
  if (/\b(remote|home ?office|work from home)\b/i.test(where)) return "remote";
  if (/\b(on[- ]?site|vor ort|präsenz)\b/i.test(where)) return "onsite";
  return null;
}

const GERMAN_WORDS = /\b(und|der|die|das|wir|du|dich|sie|für|mit|bist|sind|dein|deine|ihre|unser|unsere|eine|einen|oder|auf|bei)\b/gi;
const ENGLISH_WORDS = /\b(and|the|we|you|your|our|for|with|are|will|is|to|of|an|or|on|join|looking)\b/gi;

/** The language most of the small words are in; null for a text too short or too mixed to tell. */
export function languageOf(text: string): (typeof LANGUAGES)[number] | null {
  const start = text.slice(0, 4000);
  const de = start.match(GERMAN_WORDS)?.length ?? 0;
  const en = start.match(ENGLISH_WORDS)?.length ?? 0;
  if (Math.max(de, en) < 5) return null;
  return de >= en * 2 ? "de" : en >= de * 2 ? "en" : null;
}

/** The fixed duration in months the posting names, or null. */
export function statedDurationMonths(text: string): number | null {
  const m =
    /(?:for|duration|dauer|für|zeitraum|period of|at least|mindestens|minimum(?: of)?)\s*:?\s*(?:a\s+)?(?:period of\s+)?(?:at least\s+|mindestens\s+)?(\d{1,2})\s*(?:months?|monate?n?)(?![\p{L}])/iu.exec(text) ??
    /\b(\d{1,2})[- ]?(?:months?|monats?)[- ](?:internship|praktikum|contract|position|role)/iu.exec(text);
  const months = m ? Number(m[1]) : null;
  return months && months > 0 && months <= 36 ? months : null;
}

const HOURS_RANGE = String.raw`(\d{1,2})(?:\s*(?:-|–|to|bis)\s*\d{1,2})?`;
const HOURS_PATTERNS = [
  new RegExp(String.raw`${HOURS_RANGE}\s*(?:h|hrs?|hours?|stunden|std\.?)\s*(?:/|per|a|pro|in der|die)\s*(?:week|wk|woche|w)(?![\p{L}])`, "giu"),
  new RegExp(String.raw`${HOURS_RANGE}[- ](?:hour|stunden)[- ](?:week|woche)`, "giu"),
];
const UPPER_BOUND = /(?:up to|bis zu|max(?:imum|imal|\.)?(?: of)?|höchstens|no more than)\s*$/i;

/** The fewest weekly hours the posting asks for, or null when it names none; "up to 20 hours" asks for none. */
export function leastWeeklyHours(text: string): number | null {
  const asked = HOURS_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)])
    .filter((m) => !UPPER_BOUND.test(text.slice(Math.max(0, m.index - 20), m.index)))
    .map((m) => Number(m[1]));
  return asked.length > 0 ? Math.min(...asked) : null;
}
