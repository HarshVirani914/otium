// The checks that need no model, which a written cover letter or CV must pass to go out
// unattended: numbers, qualifiers, skills and tools, stock phrases and the absence list, each
// against the evidence the writer was given, then the writer's claim map for a letter, where a
// claim about the company must rest on the brief or the posting, and for a CV that each sentence
// names facts that exist. They match words, so a claim put in other words
// passes them; reading claims for their meaning is not done here.

import type { Story } from "../core/evidence.ts";
import { skillForms } from "../discovery/scoring.ts";
import type { BriefPoint } from "./brief.ts";
import type { WrittenCv } from "./cv-writer.ts";
import type { Claim } from "./writer.ts";

export const LETTER_CHECKS = ["numbers", "qualifiers", "skills", "stock_phrases", "absences", "claims"] as const;

/** One check's result: it passed when it found nothing. */
export interface LetterCheck {
  check: (typeof LETTER_CHECKS)[number];
  failures: string[];
}

export interface LetterFacts {
  /** The profile as the writer got it, which holds the logistics. */
  profile: string;
  stories: Story[];
  posting: string;
  /** The company brief the writer was given. */
  brief?: BriefPoint[];
  /** The company's name; a sentence naming it is read as one about the company. */
  company?: string;
  /** Skills and tools to look for in the letter; one the evidence does not name may not be claimed. */
  terms: string[];
  /** Groups of words that mean the same skill. */
  synonyms: string[][];
  /** The writer's claim map: what each claim of the text rests on. */
  claims: Claim[];
  /** The logistics paragraph the writer was shown, if any. */
  logistics?: string;
  /** Every sentence is about the user, as on a CV, which is written without "I". */
  allAboutUser?: boolean;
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

// The writer names the languages it writes in: one list covers each way to say a qualifier in both.
const SAME_QUALIFIER = [
  ["about", "around", "roughly", "approximately", "circa", "ca.", "~", "etwa", "rund", "ungefähr", "knapp"],
  ["co-developed", "co-built", "co-authored", "together with", "jointly", "mitentwickelt", "gemeinsam", "zusammen mit"],
  ["early version", "early stage", "first version", "prototype", "erste version", "frühe version", "frühen version", "prototyp"],
  ["in testing", "being tested", "test phase", "testphase", "im test", "in erprobung"],
  ["in development", "in progress", "in entwicklung", "in arbeit"],
  ["helped", "contributed", "assisted", "mitgeholfen", "mitgewirkt", "unterstützt", "beigetragen"],
  ["course project", "university project", "coursework", "in a course", "kursprojekt", "studienprojekt", "uni-projekt", "im studium", "im rahmen eines kurses"],
  ["friends", "freunde", "freunden"],
  ["pilot", "pilotprojekt", "pilotphase"],
  ["proof of concept", "machbarkeitsstudie"],
  ["planned", "plan to", "geplant", "plane"],
];

function keeps(sentence: string, qualifier: string): boolean {
  const wanted = qualifier.toLowerCase();
  // A qualifier with no listed wording cannot be found in a letter in another language, or in
  // other words, so asking for it would hold every honest letter; the writer still sees it.
  const group = SAME_QUALIFIER.find((g) => g.includes(wanted));
  if (!group) return true;
  return group.some((q) => (q === "~" || q.endsWith(".") ? sentence.toLowerCase().includes(q) : says(sentence, q)));
}

type Fact = Story["facts"][number];

/** What must be said with a fact; an estimate is marked as one even when it lists no qualifier. */
const qualifiersOf = (f: Fact): string[] => (f.qualifiers.length === 0 && f.number?.basis === "estimate" ? ["about"] : f.qualifiers);

/**
 * A sentence is held to a fact's qualifiers when it gives the fact's number, or names a tool,
 * and every fact that has that number or tool is a qualified one.
 */
function droppedQualifiers(letter: string, facts: Fact[]): string[] {
  const out: string[] = [];
  const hold = (sentence: string, what: string, holding: Fact[]): void => {
    if (holding.length === 0 || holding.some((f) => qualifiersOf(f).every((q) => keeps(sentence, q)))) return;
    const missing = qualifiersOf(holding[0]!).filter((q) => !keeps(sentence, q));
    out.push(`${what} is said without “${missing.join("”, “")}”: “${sentence}”`);
  };
  const numbersOf = (f: Fact): string[] => (f.number ? numbersIn(f.number.value) : []);
  for (const sentence of sentences(letter)) {
    for (const n of new Set(numbersIn(sentence))) hold(sentence, `the number ${n}`, facts.filter((f) => numbersOf(f).includes(n)));
    for (const tool of new Set(facts.flatMap((f) => f.tools))) {
      if (says(sentence, tool)) hold(sentence, tool, facts.filter((f) => f.tools.includes(tool)));
    }
  }
  return out;
}

const FIRST_PERSON = /(?<![\p{L}])(i|i'm|i've|i'd|my|me|mine|ich|mein\p{L}*|mir|mich)(?![\p{L}])/iu;
const GAP = /\b(not yet|not (?:used|worked|run|built)|have not(?! only)|haven't|never|no (?:\p{L}+ )?experience|new to|would learn|will learn|to learn|noch nicht|noch kein\p{L}*|keine? (?:\p{L}+ )?erfahrung|nicht gearbeitet|neu für mich|für mich neu|nicht (?:vollständig|ganz|komplett) abdecken|(?:cannot|can't) (?:fully )?cover|einarbeiten|erarbeiten|aneignen|lernen|einstieg in|pick(?:ing)? up|ramp(?:ing)? up)\b/iu;
const DENIED = /\b(not(?! only)|no|never|without|isn't|doesn't|nicht(?! nur)|kein\p{L}*|nie|ohne)\b/iu;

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

const SMALL_WORDS = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "is", "was", "it", "and", "or", "with", "for", "by", "as", "be", "been"]);

/**
 * Claims of the absence list the letter makes: the item's words in its order, close together, in
 * a sentence that does not deny it. What a fact of another story says may be said: the letter's
 * sentence may well be about that one.
 */
function claimedAbsences(letter: string, stories: Story[]): string[] {
  return stories.flatMap((story) => story.absences.map((absence) => ({ story, absence }))).flatMap(({ story, absence }) => {
    // What is in brackets says why the claim is false; it is not part of the claim.
    const words = (absence.replace(/\([^)]*\)/g, " ").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*[\p{L}\p{N}+#]|[\p{L}\p{N}]/gu) ?? []).filter((w) => !SMALL_WORDS.has(w));
    if (words.length === 0) return [];
    const claim = new RegExp(`(?<![\\p{L}\\p{N}])${words.map(escaped).join("(?:[^\\p{L}\\p{N}]+[\\p{L}\\p{N}'-]+){0,3}?[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`, "iu");
    if (stories.some((other) => other !== story && other.facts.some((f) => claim.test([f.says, ...f.qualifiers].join(" "))))) return [];
    const found = sentences(letter).find((s) => {
      const at = claim.exec(s);
      return at !== null && !DENIED.test(s.slice(0, at.index + at[0].length));
    });
    return found ? [`it claims “${absence}”, which you must never claim: “${found}”`] : [];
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

/** Whether a sentence must be in the claim map: it says something about the user or the company, or gives a number. */
const needsSource = (sentence: string, company: string): boolean =>
  numbersIn(sentence).length > 0 || (FIRST_PERSON.test(sentence) && !GAP.test(sentence) && !COURTESY.test(sentence)) || aboutCompany(sentence, company);

/** The sentences of a text that say something about the company. */
export const companyClaims = (text: string, company: string): string[] => sentences(text).filter((s) => aboutCompany(s, company));

/** What a claim about the company may rest on: its facts and profile say nothing about it. */
const ofCompany = (id: string): boolean => id === "posting" || id.startsWith("brief/");

/** A text as it is compared with another: quotes, spacing, case and the final punctuation aside. */
const comparable = (text: string): string =>
  text.toLowerCase().replace(/[“”„"‘’']/g, "").replace(/\s+/g, " ").replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, "");

const factText = (story: Story, f: Fact): string =>
  [story.for_whom, story.dates, story.role, f.says, f.number?.value ?? "", f.number?.meaning ?? "", ...f.tools, ...f.qualifiers].join("\n");

/**
 * What is wrong with the claim map of a text: a claim without a source, a claim about the
 * company that rests on neither the brief nor the posting, a source that was not given, or a
 * number or qualifier that differs from the claim's own sources. A source is "story/fact",
 * "brief/N", "profile", "posting" or "logistics".
 */
function untracedClaims(text: string, { profile, stories, posting, brief = [], company = "", logistics, claims }: LetterFacts): string[] {
  const sources = new Map<string, { says: string; fact?: Fact }>([["profile", { says: profile }], ["posting", { says: posting }]]);
  if (logistics) sources.set("logistics", { says: logistics });
  for (const point of brief) sources.set(point.id, { says: point.text });
  for (const story of stories) for (const fact of story.facts) sources.set(`${story.id}/${fact.id}`, { says: factText(story, fact), fact });

  // An entry whose words are not in the text is about some other text, and traces nothing.
  const made = claims.filter((c) => comparable(c.text) && comparable(text).includes(comparable(c.text)));
  const traced = made.filter((c) => c.from.length > 0).map((c) => ({ says: comparable(c.text), from: c.from }));
  const out = sentences(text).flatMap((s) => {
    if (!needsSource(s, company)) return [];
    const covering = traced.filter((c) => c.says.includes(comparable(s)));
    if (covering.length === 0) return [`the claim map has no source for “${s}”`];
    if (!aboutCompany(s, company) || covering.some((c) => c.from.some(ofCompany))) return [];
    return [`the claim about the company rests on nothing in the company brief or the posting: “${s}”`];
  });

  for (const claim of made) {
    const missing = claim.from.filter((id) => !sources.has(id));
    out.push(...missing.map((id) => `the claim “${claim.text}” rests on ${id}, which the writer was not given`));
    const found = claim.from.flatMap((id) => sources.get(id) ?? []);
    // With a source missing, its numbers cannot be told from wrong ones.
    if (missing.length > 0 || found.length === 0) continue;
    out.push(...unknownNumbers(claim.text, found.map((s) => s.says)).map((n) => `the number ${n.number} is not in ${claim.from.join(", ")}, which the claim “${claim.text}” rests on`));
    for (const { fact } of found) {
      if (!fact) continue;
      // The mark an estimate needs without a listed qualifier belongs to its number only.
      const givesNumber = fact.number !== undefined && numbersIn(fact.number.value).some((n) => numbersIn(claim.text).includes(n));
      if (fact.qualifiers.length === 0 && !givesNumber) continue;
      const dropped = qualifiersOf(fact).filter((q) => !keeps(claim.text, q));
      if (dropped.length > 0) out.push(`the claim “${claim.text}” leaves out “${dropped.join("”, “")}” of its fact`);
    }
  }
  return out;
}

/** Every check of one written letter, in a fixed order, each with what it found. */
export function checkLetter(letter: string, given: LetterFacts): LetterCheck[] {
  const { profile, stories, posting, brief = [], terms, synonyms, allAboutUser = false } = given;
  const facts = stories.flatMap((s) => s.facts);
  // Not the ids, the sources of numbers or the absence list: none of those backs a claim.
  const told = stories.flatMap((s) => [s.for_whom, s.dates, s.role, ...s.facts.flatMap((f) => [f.says, f.number?.value ?? "", f.number?.meaning ?? "", ...f.tools, ...f.qualifiers])]);
  const evidence = [profile, ...told].join("\n");
  const found: Record<LetterCheck["check"], string[]> = {
    numbers: unknownNumbers(letter, [profile, ...told, posting, ...brief.map((p) => p.text)]).map((n) => `the number ${n.number} is in none of your facts, your logistics, the posting or the company brief: “${n.context}”`),
    qualifiers: droppedQualifiers(letter, facts),
    skills: unbackedSkills(letter, evidence, terms, synonyms, allAboutUser),
    stock_phrases: [...stockPhrasesIn(letter).map((p) => `the stock phrase “${p}”`), ...webAddressesIn(letter).map((u) => `the web address “${u}”: a letter holds no links, so remove it`)],
    absences: claimedAbsences(letter, stories),
    claims: untracedClaims(letter, given),
  };
  return LETTER_CHECKS.map((check) => ({ check, failures: found[check] }));
}

/** One check of a written CV: those of a letter, and `trace`, that each sentence names its facts. */
export interface CvCheck {
  check: "trace" | LetterCheck["check"];
  failures: string[];
}

/** The summary names facts of any story; a bullet only those of the story it stands under. */
function untraced(cv: WrittenCv, stories: Story[]): string[] {
  const idsOf = (story: Story): string[] => story.facts.map((f) => `${story.id}/${f.id}`);
  const lines = [
    { line: cv.summary, known: stories.flatMap(idsOf), whose: "your facts" },
    ...cv.sections.flatMap(({ story, bullets }) => bullets.map((line) => ({ line, known: stories.filter((s) => s.id === story).flatMap(idsOf), whose: `the facts of ${story}` }))),
  ];
  return lines.flatMap(({ line, known, whose }) =>
    line.facts.length === 0
      ? [`no fact is named for “${line.text}”`]
      : line.facts.filter((f) => !known.includes(f)).map((f) => `${f} is not one of ${whose}: “${line.text}”`),
  );
}

/** Every check of one written CV, in a fixed order. The posting backs nothing here: a CV speaks of the user alone. */
export function checkCv(cv: WrittenCv, facts: Omit<LetterFacts, "posting" | "brief" | "company" | "allAboutUser" | "claims" | "logistics">): CvCheck[] {
  const text = [cv.summary, ...cv.sections.flatMap((s) => s.bullets)].map((l) => l.text).join("\n");
  // A CV has no claim map: each of its sentences names its facts, which `trace` reads.
  const shared = checkLetter(text, { ...facts, posting: "", claims: [], allAboutUser: true }).filter((c) => c.check !== "claims");
  return [{ check: "trace", failures: untraced(cv, facts.stories) }, ...shared];
}
