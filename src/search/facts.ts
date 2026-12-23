// What the job list's filters go by, read once from a posting's own words: the kind of job, level,
// work mode, language, German level and salary. A fact the posting does not state is null and
// never guessed, except the kind, which is full-time unless the title names another.

import { levelOf, type Level } from "../discovery/filters.ts";
import { germanRequirement } from "../discovery/german.ts";
import { roleType, type GermanLevel, type RoleType } from "../jobs/terms.ts";

export const WORK_MODES = ["remote", "hybrid", "onsite"] as const;
export const LANGUAGES = ["de", "en"] as const;
export const PAY_PERIODS = ["year", "month", "hour"] as const;

export const CURRENCIES = ["EUR", "USD", "GBP", "CHF"] as const;

export interface Salary {
  from: number;
  /** Null when only one figure is stated. */
  to: number | null;
  period: (typeof PAY_PERIODS)[number];
  currency: (typeof CURRENCIES)[number];
}

export interface Facts {
  kind: RoleType;
  level: Level | null;
  workMode: (typeof WORK_MODES)[number] | null;
  language: (typeof LANGUAGES)[number] | null;
  /** The German level required, when one is clearly named. */
  german: GermanLevel | null;
  salary: Salary | null;
}

export function factsOf(p: { title: string; location: string; description: string }): Facts {
  const german = germanRequirement(p.description);
  return {
    kind: roleType(p),
    level: levelOf(p),
    workMode: workModeIn(`${p.location} ${p.title}`),
    language: languageOf(p.description),
    german: german.required && german.confidence >= 0.7 ? german.level : null,
    salary: salaryIn(p.description),
  };
}

function workModeIn(where: string): Facts["workMode"] {
  if (/\bhybrid\b/i.test(where)) return "hybrid";
  if (/\b(remote|home ?office|work from home)\b/i.test(where)) return "remote";
  if (/\b(on[- ]?site|vor ort|präsenz)\b/i.test(where)) return "onsite";
  return null;
}

const GERMAN_WORDS = /\b(und|der|die|das|wir|du|dich|sie|für|mit|bist|sind|dein|deine|ihre|unser|unsere|eine|einen|oder|auf|bei)\b/gi;
const ENGLISH_WORDS = /\b(and|the|we|you|your|our|for|with|are|will|is|to|of|an|or|on|join|looking)\b/gi;

/** The language most of the small words are in; null for a text too short or too mixed to tell. */
function languageOf(text: string): Facts["language"] {
  const start = text.slice(0, 4000);
  const de = start.match(GERMAN_WORDS)?.length ?? 0;
  const en = start.match(ENGLISH_WORDS)?.length ?? 0;
  if (Math.max(de, en) < 5) return null;
  return de >= en * 2 ? "de" : en >= de * 2 ? "en" : null;
}

const CURRENCY = String.raw`(?:€|eur(?:o)?\b|\$|usd\b|£|gbp\b|chf\b)`;
const AMOUNT = String.raw`\d{1,3}(?:[., ]\d{3}){1,2}(?:,\d{2}|\.\d{2})?|\d{1,7}(?:[.,]\d{1,2})?`;
const FIGURE = String.raw`(?:(${CURRENCY}) ?)?(${AMOUNT})(?: ?(k\b))?(?: ?(${CURRENCY}))?`;
const RANGE = new RegExp(String.raw`${FIGURE}(?: ?(?:-|–|—|bis|to|und|and) ?(?:zu )?${FIGURE})?`, "giu");
const PAY = /gehalt|vergütung|lohn|verdienst|brutto|salary|compensation|\bpay\b|wage|\bbase\b/i;
/** A dollar beside these is not the US one, which a bare $ is read as. */
const OTHER_DOLLAR = /\b(cad|aud|nzd|sgd|hkd)\b|\b[ca]\$/i;
/** Money beside these is not what the job pays. */
const NOT_PAY = /budget|umsatz|revenue|raised|funding|prämie|bonus|zuschuss|ticket|gutschein|allowance|weiterbildung/i;
const PERIODS: [Salary["period"], RegExp, [number, number]][] = [
  ["hour", /stunde|stündlich|\/\s*h\b|\/\s*std|per hour|hourly|an hour/i, [5, 300]],
  ["month", /monat|\/\s*month|per month|monthly|a month|mtl/i, [300, 15_000]],
  ["year", /jahr|jährlich|p\.\s?a\.|per year|annual|yearly|a year|per annum/i, [12_000, 500_000]],
];

const LONGEST_CLAUSE = 1000;

/** The first salary a text states, with its period; null when no figure is clearly one. */
export function salaryIn(text: string): Salary | null {
  // A posting's text is anyone's: runs of spaces and endless lines would make the figures slow to match.
  for (const written of text.replace(/[^\S\n]+/g, " ").split(/\n|[!?;]|\.(?= \p{Lu})/u)) {
    const clause = written.slice(0, LONGEST_CLAUSE);
    if (!new RegExp(CURRENCY, "iu").test(clause) || NOT_PAY.test(clause) || OTHER_DOLLAR.test(clause)) continue;
    for (const m of clause.matchAll(RANGE)) {
      const sign = m[1] ?? m[4] ?? m[5] ?? m[8];
      if (!sign) continue;
      const thousands = m[3] !== undefined || m[7] !== undefined;
      const from = amount(m[2]!, thousands);
      const to = m[6] === undefined ? null : amount(m[6], thousands);
      const period = PERIODS.find(([, words, [least, most]]) => words.test(clause) && from >= least && (to ?? from) <= most);
      // An hourly wage is one by its unit; a larger sum also needs a word for pay, or its period right behind it.
      const near = clause.slice(m.index + m[0].length, m.index + m[0].length + 25);
      if (!period || (period[0] !== "hour" && !PAY.test(clause) && !period[1].test(near))) continue;
      if (to !== null && to < from) continue;
      return { from, to, period: period[0], currency: currencyOf(sign) };
    }
  }
  return null;
}

/** "60.000", "60,000", "60 000", "16,50" and "55" with a k as numbers. */
function amount(written: string, thousands: boolean): number {
  const grouped = written.replace(/[.,\s](?=\d{3}(?:\D|$))/g, "").replace(",", ".");
  return Number(grouped) * (thousands ? 1000 : 1);
}

function currencyOf(sign: string): Salary["currency"] {
  const s = sign.toLowerCase();
  return s === "$" || s === "usd" ? "USD" : s === "£" || s === "gbp" ? "GBP" : s === "chf" ? "CHF" : "EUR";
}
