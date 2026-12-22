// The checks that need no model, run on what was written for one application: numbers, skills
// and tools, stock phrases and web addresses, and which sentences speak of the company. They
// match words, so a claim put in other words passes them; reading claims for their meaning is
// the judge's work.

import { skillForms } from "../discovery/scoring.ts";

/** What the checks found wrong; it passed when they found nothing. */
export interface LetterCheck {
  check: "claims";
  failures: string[];
}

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

const numbersIn = (text: string): string[] => [...undated(text).matchAll(NUMBER)].map((m) => normal(m[0]));

const around = (text: string, index: number, length: number): string =>
  text.slice(Math.max(0, index - 50), index + length + 50).replace(/\s+/g, " ").trim();

/** The numbers of a text that none of the sources holds, each with the words around it. */
export function unknownNumbers(text: string, sources: string[]): { number: string; context: string }[] {
  const known = new Set(sources.flatMap(numbersIn));
  return [...undated(text).matchAll(NUMBER)]
    .filter((m) => !known.has(normal(m[0])))
    .map((m) => ({ number: m[0], context: around(text, m.index, m[0].length) }));
}

// Phrases hiring managers read as filler; kept short on purpose, since each one holds a letter.
const STOCK = [
  "passionate", "leidenschaft", "hochmotiviert", "highly motivated", "teamplayer", "team player",
  "dynamic", "dynamisch", "cutting-edge", "state-of-the-art", "synergy", "synergie", "leverage",
  "mehrwert", "i am excited to apply", "mit großem interesse", "hiermit bewerbe ich mich",
  "thrilled", "spannende herausforderung", "exciting challenge", "fast-paced", "go-getter",
];

export function stockPhrasesIn(text: string): string[] {
  const lower = text.toLowerCase();
  return STOCK.filter((p) => lower.includes(p));
}

// A letter carries no web address: the CV header holds the contact links, and a demo link is one
// more claim to check and one more thing for a reader to click away to.
const WEB_ADDRESS = /https?:\/\/\S+|\bwww\.\S+|\b[\w-]+(\.[\w-]+)*\.(com|dev|app|io|de|eu|org|net)\b(\/\S*)?/i;

export function webAddressesIn(text: string): string[] {
  return [...text.matchAll(new RegExp(WEB_ADDRESS, "gi"))].map((m) => m[0]);
}

export const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (term: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(term)}(?![\\p{L}\\p{N}])`, "iu");
export const says = (text: string, term: string): boolean => word(term).test(text);

// A sentence ends before a capital, so "ca. 30" and "z. B. 3" stay whole. "but" starts a new
// claim, so that "I have not used X, but I know Y" excuses only X.
const sentences = (text: string): string[] =>
  text.split(/\n+|(?<=[.!?])\s+(?=\p{Lu})|;|,\s+(?=(?:and|und) (?:I|ich)\b)|\b(?=(?:but|aber|jedoch)\b)/u).map((s) => s.trim()).filter(Boolean);

const FIRST_PERSON = /(?<![\p{L}])(i|i'm|i've|i'd|my|me|mine|ich|mein\p{L}*|mir|mich)(?![\p{L}])/iu;
const GAP = /\b(not yet|not (?:used|worked|run|built)|have not(?! only)|haven't|never|no (?:\p{L}+ )?experience|new to|would learn|will learn|to learn|noch nicht|noch kein\p{L}*|keine? (?:\p{L}+ )?erfahrung|nicht gearbeitet|neu für mich|für mich neu|nicht (?:vollständig|ganz|komplett) abdecken|(?:cannot|can't) (?:fully )?cover|einarbeiten|erarbeiten|aneignen|lernen|einstieg in|pick(?:ing)? up|ramp(?:ing)? up)\b/iu;

/** Skills the letter claims that the evidence does not name; a sentence about the company, or naming a gap, claims nothing. */
export function unbackedSkills(letter: string, evidence: string, terms: string[], synonyms: string[][], allAboutUser: boolean): string[] {
  const backed = (term: string): boolean => {
    const group = synonyms.find((g) => g.some((s) => s.toLowerCase() === term)) ?? [];
    return [term, ...group].some((t) => says(evidence, t));
  };
  const unbacked = [...new Set(terms.flatMap(skillForms))].filter((t) => !backed(t));
  const claims = sentences(letter).filter((s) => (allAboutUser || FIRST_PERSON.test(s)) && !GAP.test(s));
  return unbacked.flatMap((term) => {
    const claim = claims.find((s) => says(s, term));
    return claim ? [`${term} is in none of your facts: “${claim}”`] : [];
  });
}

// Sentences that ask for or look forward to something claim nothing.
const COURTESY = /\b(look(?:ing)? forward|(?:would|i'd) (?:be (?:glad|happy|pleased)|love to|like to|welcome)|happy to (?:talk|discuss)|thank you|freue (?:ich )?mich|würde mich\b[^.]*\bfreuen|gerne?\b[^.]*\bgespräch|vielen dank)/i;

// German "Sie" and "Ihr" address the company only when capitalised.
const TO_COMPANY = [/\b(you|your|you're|you've)\b/i, /(?<![\p{L}])(Sie|Ihr|Ihre[mnrs]?|Ihnen)(?![\p{L}])/u];
const GREETING = /^(dear|hello|hi|sehr geehrte|liebe|hallo|guten tag)(?![\p{L}])/iu;

/** The name as a letter says it, without the legal form. */
const shortName = (company: string): string => company.replace(/[\s,]+(gmbh(\s*&\s*co\.?\s*kg)?|ag|se|kg|inc\.?|ltd\.?|llc|b\.v\.)\s*$/i, "").trim();

/** Whether a sentence says something about the company: it speaks to or names it, and is not about the user. */
function aboutCompany(sentence: string, company: string): boolean {
  if (FIRST_PERSON.test(sentence) || GAP.test(sentence) || COURTESY.test(sentence) || GREETING.test(sentence) || sentence.endsWith("?")) return false;
  const name = shortName(company);
  return TO_COMPANY.some((p) => p.test(sentence)) || (name !== "" && says(sentence, name));
}

/** The sentences of a text that say something about the company. */
export const companyClaims = (text: string, company: string): string[] => sentences(text).filter((s) => aboutCompany(s, company));
