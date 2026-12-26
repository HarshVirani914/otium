// The form question where the user found the job. Decides whether a question asks that, and which
// answer is true for the place Otium found it, among the options a form offers. The user need not
// care about it, so it never stops an application that has a true option. It records nothing.

import type { PostingSource } from "../jobs/posting.ts";
import { SITES, type Site } from "../pacing/config.ts";
import { normalise } from "./bank.ts";
import { speaksOfConsent } from "./kinds.ts";

/** The `ref` recorded for an answer given by this rule. */
export const WHERE_FOUND_RULE = "where-found";

/** Where Otium found a job: a portal, the employment agency's job site or the company's own job page. */
export type FoundAt = Site | "bundesagentur" | "company";

/** Where a posting's source is, as a form would name it: every board an adapter reads is a company's own. */
export const foundAt = (source: PostingSource): FoundAt => (source === "bundesagentur" || (SITES as readonly string[]).includes(source) ? (source as FoundAt) : "company");

/** Tested against the normalised question: no case, accents or punctuation. */
const ASKED = [
  /\b(?:how|where) (?:did|have) you (?:first |originally )?(?:(?:hear|heard|find out|found out|learn|learned|become aware) (?:about|of|that)|come across)\b/,
  /\b(?:how|where) (?:did|have) you (?:first |originally )?(?:find|found|see|seen|discover|discovered) (?:out about |about )?(?:us|(?:this|the|our) (?:job|position|role|vacancy|opening|posting|opportunity|advert\w*|company))\b/,
  /\b(?:wo|wie|woher|wodurch) (?:hast|haben|bist|sind) (?:du|sie)\b.* (?:aufmerksam geworden|(?:von|uber) .*(?:erfahren|gehort))\b/,
  /\bwo (?:hast|haben) (?:du|sie)\b.*\b(?:stelle\w*|job|position|anzeige|uns|ausschreibung)\b.* (?:gefunden|entdeckt|gesehen)\b/,
  /^(?:source of (?:the |your )?application|application source|bewerbungsquelle|wie aufmerksam geworden|aufmerksam geworden durch)$/,
];
const GERMAN = /\b(?:wo|wie|woher|wodurch|bewerbungsquelle|aufmerksam)\b/;

/** The longest question and option this rule takes: whatever is longer says more than where. */
const LONGEST = 120;
/** A second question in the same field. */
const MORE = /\?.*\?|\b(?:why|what|warum|weshalb|was|motivation)\b/i;

/** Whether a question asks where the user found the job or heard of the company, and nothing else: a second question or a consent in it is for the other rules. */
export const asksWhereFound = (question: string): boolean =>
  question.length <= LONGEST && !MORE.test(question) && !speaksOfConsent(question) && ASKED.some((p) => p.test(normalise(question)));

const NAMED: Record<Exclude<FoundAt, "company">, { name: string; option: RegExp }> = {
  linkedin: { name: "LinkedIn", option: /linked ?in/ },
  xing: { name: "XING", option: /\bxing\b/ },
  stepstone: { name: "StepStone", option: /step ?stone/ },
  indeed: { name: "Indeed", option: /\bindeed\b/ },
  bundesagentur: { name: "Bundesagentur für Arbeit", option: /arbeitsagentur|agentur fur arbeit|arbeitsamt|employment agency/ },
};
/** Other places by name, and people: never where Otium found a job, whatever else the option says. */
const NOT_THERE = /glassdoor|monster|google|facebook|instagram|twitter|tiktok|youtube|kununu|github|newsletter|referr|empfehl|friend|freund|famil|bekannt|colleague|kolleg|employee|mitarbeit|recruiter|headhunter|messe|fair|event|universit|hochschule|zeitung|print/;

const COMPANY_PAGE = /karriere ?(?:seite|portal|website|webseite)|career ?s? (?:page|site|website|portal)|(?:company|corporate|our|your|unsere|eure|ihre|firmen|unternehmens) ?(?:web ?site|web ?seite|home ?page|site)|^(?:web ?site|web ?seite|home ?page)$/;
const JOB_BOARD = /job ?(?:board|portal|borse|site|search)|stellen(?:borse|portal|markt|anzeige)|online ?(?:borse|portal)/;
const ONLINE = /\b(?:internet|online|web|website|webseite)\b/;
const OTHER = /^(?:other|others|sonstige\w*|andere\w*|anderweitig|something else|etwas anderes)\b/;
/** Otium itself is an assistant that searched for the job. */
const ASSISTANT = /chatgpt|\bclaude\b|\bki\b|\bai (?:tool|assistant|search)/;

/**
 * The true answer for a job found at `at`: an option in the page's own words, the closest first, or a short text
 * when the form offers none. Null when no option is true, which leaves the question to the user.
 */
export function whereFound(question: string, at: FoundAt, offered: string[] | undefined): string | null {
  const options = offered?.filter((o) => o.length <= LONGEST && !speaksOfConsent(o));
  const own = at === "company" ? COMPANY_PAGE : NAMED[at].option;
  if (!options || !offered?.length) return at === "company" ? (GERMAN.test(normalise(question)) ? "Karriereseite des Unternehmens" : "Company career page") : NAMED[at].name;
  const names = Object.values(NAMED).map((n) => n.option);
  // "LinkedIn company page" is LinkedIn, and "career fair" no page: an option that names another place is not a general one.
  const general = (o: string): boolean => !NOT_THERE.test(o) && !names.some((n) => n.test(o));
  const named = at === "company" ? undefined : options.find((o) => own.test(normalise(o)) && !NOT_THERE.test(normalise(o)));
  if (named !== undefined) return named;
  const order = at === "company" ? [COMPANY_PAGE, ONLINE, JOB_BOARD, OTHER, ASSISTANT] : [JOB_BOARD, ONLINE, OTHER, ASSISTANT];
  for (const wanted of order) {
    const found = options.find((o) => wanted.test(normalise(o)) && (wanted === ASSISTANT || general(normalise(o))));
    if (found !== undefined) return found;
  }
  return null;
}
