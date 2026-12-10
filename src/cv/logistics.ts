// The logistics paragraph of a cover letter: start date, hours, availability, location and
// work permit, built from the profile and the posting in the letter's language. Owns those
// sentences, the gaps a writer may frame, and recognising logistics stated anywhere else.
// It writes no file, and judges no fit.

import type { CvData } from "./data.ts";
import { availableUntil, formatDate, formatMonth, locationCase, parseDate } from "./jd.ts";
import type { JobPosting, Lang } from "./types.ts";

export interface BuiltLogistics {
  /** The paragraph, to be sent word for word. */
  text: string;
  /** Where the user falls short of the posting, in English, for whoever frames it. */
  gaps: string[];
}

const FULL_TIME = /full[- ]?time|vollzeit/i;

/** Builds the paragraph for one job; throws when the posting has no start date. */
export function buildLogistics(data: CvData, jd: JobPosting, lang: Lang): BuiltLogistics {
  const de = lang === "de";
  const profile = data.profile();
  const L = profile.logistics ?? {};
  const hours = L.weekly_hours;
  // Weekly hours are what makes a profile a student's, and a student is never offered as full-time.
  const student = Boolean(hours);
  const until = student ? availableUntil(data) : null;
  const sentences: string[] = [];
  const gaps: string[] = [];

  if (!jd.start_date && !jd.start_text) throw new Error("job_posting.md: start_date is missing — ask the user for the start date");
  const start = jd.start_date ? parseDate(jd.start_date) : null;
  // start_text ("April or May 2027") wins over the date when the user gave a range.
  if (jd.start_text) sentences.push(de ? `Möglicher Beginn: ${jd.start_text}.` : `My possible start is ${jd.start_text}.`);
  else sentences.push(de ? `Ich kann am ${formatDate(start!, lang)} beginnen.` : `I can start on ${formatDate(start!, lang)}.`);

  const enrolled = student && !(until && start && start > until);
  if (hours && enrolled) {
    sentences.push(
      de
        ? `In der Vorlesungszeit kann ich ${hours.semester} Stunden pro Woche arbeiten, in der vorlesungsfreien Zeit ${hours.breaks} Stunden.`
        : `I can work ${hours.semester} hours a week during term and ${hours.breaks} hours a week in the breaks.`,
    );
  } else if (!student && jd.role_type === "full-time") {
    sentences.push(de ? "Ich kann in Vollzeit arbeiten." : "I can work full-time.");
  }
  if (until) {
    const month = formatMonth(until, lang);
    if (enrolled) sentences.push(de ? `Als Student stehe ich bis ${month} zur Verfügung.` : `I am available as a student until ${month}.`);
    else sentences.push(de ? `Mein Studium endet im ${month}.` : `My studies end in ${month}.`);
  }

  const place = locationCase(data, jd.city, jd.work_mode);
  const own = profile.personal as { location?: { city?: string; display_de?: string } } | undefined;
  const home = (de ? own?.location?.display_de : null) ?? L.current_location ?? own?.location?.city ?? "";
  const atHome = [own?.location?.city, own?.location?.display_de, L.current_location].some((name) => name?.toLowerCase() === jd.city?.toLowerCase());
  const willing = L.relocation?.willing === true;
  const lives = (city: string): string => (de ? `Ich wohne in ${city}.` : `I live in ${city}.`);
  if (place === "remote") {
    if (home) sentences.push(de ? `Ich würde von ${home} aus remote arbeiten.` : `I would work remotely from ${home}.`);
  } else if (place === "commute") {
    sentences.push(atHome ? lives(jd.city) : de ? `Ich wohne in Pendelnähe zu ${jd.city}.` : `I live within commuting distance of ${jd.city}.`);
  } else if (place === "relocate") {
    if (willing) sentences.push(de ? `Für die Stelle ziehe ich gern nach ${jd.city}.` : `I am happy to relocate to ${jd.city}.`);
    else {
      if (home) sentences.push(lives(home));
      gaps.push(`The job is on site in ${jd.city} and the candidate does not relocate.`);
    }
  }

  const permit = permitSentence(data, jd, lang);
  if (permit && !(student && FULL_TIME.test(permit))) sentences.push(permit);

  if (hours && enrolled) {
    if (jd.role_type === "full-time") gaps.push(`The posting is for a full-time role; the candidate is a student and can work ${hours.semester} hours a week during term.`);
    else if ((jd.hours_per_week ?? 0) > hours.semester) gaps.push(`The posting asks for ${jd.hours_per_week} hours a week; the candidate can work ${hours.semester} during term.`);
  }
  if (until && start && jd.duration_months) {
    // The last day of the contract: the day before the same date that many months later.
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + jd.duration_months, start.getUTCDate() - 1));
    if (end > until) gaps.push(`The contract runs ${jd.duration_months} months, until ${formatMonth(end, "en")}; the candidate is available only until ${formatMonth(until, "en")}.`);
  }

  return { text: sentences.join(" "), gaps };
}

/** The user's own approved permit sentence for this kind of role, or null: code states no permit it was not given. */
function permitSentence(data: CvData, jd: JobPosting, lang: Lang): string | null {
  const { letter } = data.config("selection");
  const id = jd.role_type === "full-time" ? letter.permit_fulltime : letter.permit;
  const item = id ? data.library().items.get(id) : undefined;
  return item?.approved && item[lang] ? String(item[lang]).trim() : null;
}

// A sentence speaks of the user's own time or place when it says so in the first person.
const OWN = String.raw`\b(?:I|I'm|I’m|[Ii]ch|[Mm]y|[Mm]ein\w*)\b`;
const own = (rest: string): RegExp => new RegExp(`(?=.*${OWN})(?=.*(?:${rest}))`);

const CLAIMS: [what: string, said: RegExp][] = [
  ["start date", /\bI (?:can|could|am able to|would be able to) (?:start|begin|join)\b|\b(?:earliest|possible) start\b|\bstart date\b|\bavailable (?:to start|from|as of|immediately)\b/i],
  ["start date", /\bich (?:kann|könnte)\b.*\b(?:beginnen|anfangen|starten|einsteigen)\b|\bab sofort\b|\b(?:Eintritts|Start)termin\b|\bMöglicher Beginn\b/i],
  ["hours", own(String.raw`\d+\s*(?:hours?|hrs?|h)\s*(?:a|per|/|each)\s*week(?=.*\b(?:work|available)\w*)|\bI (?:can|could) work\b.*\d+\s*(?:hours?|h)\b`)],
  ["hours", own(String.raw`\d+\s*(?:Stunden|Std\.?|h)\s*(?:pro|je|/|in der)\s*Woche(?=.*(?:\barbeit|verfügbar|Verfügung))|Wochenstunden`)],
  ["hours", /\b(?:I am|I'm|I can|I could|I will be|I would be)\b[^.]*\b(?:available|work|working|join|start)\b[^.]*\b(?:full|part)[- ]time\b/i],
  ["hours", /\b(?:ich (?:kann|bin|stehe|arbeite))\b[^.]*\b(?:Vollzeit|Teilzeit)\b/i],
  ["location", /\brelocat\w+|\bI (?:can |could |would )?(?:commute|work remotely)\b|\bI (?:live|reside|am based|am living)\b|\bcommuting distance\b/i],
  ["location", /\bich (?:wohne|lebe|pendle)\b|\bUmzug\b|\bumziehen\b|\b(?:ziehe|zöge)\b[^.]*\b(?:nach|um)\b|\bPendel\w+/i],
  ["work permit", /\bwork (?:permit|visa|authori[sz]ation)\b|\bright to work\b|\bauthori[sz]ed to work\b|\b(?:student visa|visa sponsorship)\b|Arbeitserlaubnis|Arbeitsgenehmigung|Aufenthalts(?:titel|erlaubnis)|\bVisum\b/i],
  ["availability", /\b(?:I am|I'm|I will be|I would be)\b[^.]*\b(?:available|enrolled)\b|\bavailable (?:until|till|through|for \w+ months)\b/i],
  ["availability", /\b(?:ich (?:bin|stehe))\b[^.]*(?:\bverfügbar\b|\bzur Verfügung\b|\beingeschrieben\b|\bimmatrikuliert\b)|\bverfügbar bis\b/i],
];

/** The logistics a text states about the user, each with the sentence that does. */
export function logisticsClaims(text: string): { what: string; sentence: string }[] {
  // A full stop after a number is a German date ("am 1. Dezember"), not the end of a sentence.
  return text.split(/(?<=[.!?])(?<!\d\.)\s+/).flatMap((sentence) => {
    const claim = CLAIMS.find(([, said]) => said.test(sentence));
    return claim ? [{ what: claim[0], sentence: sentence.trim() }] : [];
  });
}
