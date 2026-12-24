// Reads a posting by code alone, for documents made without an agent: its place, work mode, kind,
// language, hours and German, and its tasks and requirements by the headings they stand under. A
// fact the posting does not state stays unknown and is never guessed; `readingOf` says which ones.
// An automatic application has an agent read the same facts instead.

import { isWish, requiredGerman } from "../jobs/german.ts";
import { languageOf, leastWeeklyHours, statedDurationMonths, workModeIn } from "../jobs/stated.ts";
import { roleType, type LANGUAGES, type RoleType, type WORK_MODES } from "../jobs/terms.ts";
import type { ParsedPosting } from "./application.ts";

/** A posting as the user gives it; what they say of its place, kind or language stands over what its text says. */
export interface GivenPosting {
  company: string;
  title: string;
  text: string;
  url?: string | undefined;
  place?: string | undefined;
  kind?: RoleType | undefined;
  language?: (typeof LANGUAGES)[number] | undefined;
}

/** What was read of a posting, null for what it does not state. */
export interface Reading {
  place: string | null;
  work_mode: (typeof WORK_MODES)[number] | null;
  kind: RoleType;
  language: (typeof LANGUAGES)[number] | null;
  hours_per_week: number | null;
  /** How many must-haves were found; none means their heading was not recognised. */
  must_haves: number;
}

const KINDS: Record<RoleType, ParsedPosting["role_type"]> = { "working-student": "werkstudent", internship: "internship", "part-time": "part-time", "full-time": "full-time", contract: "freelance" };

const PLACE_LINE = /^(?:location|office location|place of work|arbeitsort|standort|einsatzort|dienstort|ort)\s*:\s*(\S.*)$/i;
const WORK_MODE_WORDS = /\b(?:hybrid|remote|home ?office|on[- ]?site|vor ort|work from home)\b/gi;
/** Wider than a city, so a letter must not offer to move there. */
const NO_CITY = /^(?:germany|deutschland|austria|österreich|switzerland|schweiz|europe|europa|eu|emea|dach|worldwide|weltweit|bundesweit|deutschlandweit|anywhere|flexible?|various|verschiedene|multiple locations|mehrere standorte)$/i;

/** The city a place names, as it is written there; null when it names none. */
function cityIn(place: string): string | null {
  for (const part of place.split(/[,;|/()\n]| - | – | or | oder /)) {
    const city = part.replace(WORK_MODE_WORDS, " ").replace(/^\s*(?:D-)?\d{4,5}\s+/, "").replace(/\s+/g, " ").trim();
    if (/^\p{L}[\p{L} .'-]{1,59}$/u.test(city) && !NO_CITY.test(city)) return city;
  }
  return null;
}

type Section = "tasks" | "must" | "nice" | "other";

// The first that matches decides, so that "What we offer" is not read as what is asked for.
const HEADINGS: [Section, RegExp][] = [
  ["other", /we offer|our offer|benefits|perks|wir bieten|bieten wir|punkten wir|unser angebot|about (?:us|the company)|who we are|über uns|wer wir sind|how to apply|bewirb|bewerbung|contact|kontakt|salary|gehalt|equal opportunit/i],
  ["nice", /nice[- ]to[- ]have|bonus points|plus points|preferred|von vorteil|wünschenswert|pluspunkte/i],
  ["tasks", /\btasks\b|responsibilit|what you(?:'|’)?(?:ll| will)? (?:be )?do|your (?:role|job|mission|impact)|the role|aufgaben|erwartet dich|dich erwartet|deine rolle|tätigkeit|das machst du|bewegen kannst|spielfeld|(?:deine|ihre) mission/i],
  ["must", /requirement|qualifi|your (?:profile|skills|experience)|what you(?:'|’)?(?:ll)? (?:bring|need|have)|you bring|who you are|about you|must[- ]haves?|we(?:'|’)?re looking for|we expect|profil\b|anforderung|voraussetzung|bringst du mit|du mitbringst|bringen sie mit|sie mitbringen|zeichnet dich aus|wir erwarten|wir uns wünschen|punktest du|zu uns passen/i],
];

const BULLET = /^(?:[-–—*•·●▪◦‣✓✔➤►]|\d{1,2}[.)])\s*(\S.*)$/;
const LONGEST_HEADING = 70;
const LONGEST_ITEM = 300;
const MOST_ITEMS = 25;

/** The items of a posting's sections: the list lines under a heading that names one, or its plain lines when it has no list. */
function sectionsOf(text: string): Record<Section, string[]> {
  const items: Record<Section, string[]> = { tasks: [], must: [], nice: [], other: [] };
  let section: Section = "other";
  let listed = false;
  for (const line of text.split("\n").map((l) => l.replace(/[^\S\n]+/g, " ").trim()).filter(Boolean)) {
    const bullet = BULLET.exec(line)?.[1];
    if (bullet === undefined) {
      const heading = line.replace(/^[#*\s]+|[*:\s]+$/g, "");
      const named = heading.length <= LONGEST_HEADING ? HEADINGS.find(([, words]) => words.test(heading))?.[0] : undefined;
      if (named) {
        [section, listed] = [named, false];
        continue;
      }
      // A plain line after a list is the next part of the posting, whatever it is called.
      if (listed) [section, listed] = ["other", false];
    } else listed = true;
    const item = bullet ?? line;
    if (item.length <= LONGEST_ITEM && items[section].length < MOST_ITEMS) items[section].push(item);
  }
  return items;
}

/** The posting's facts and lists in the shape job_posting.md takes them. */
export function readPosting(given: GivenPosting): ParsedPosting {
  const read = factsIn(given);
  const { tasks, must, nice } = sectionsOf(given.text);
  const german = requiredGerman(given.text);
  const words = `${given.title}\n${given.text}`;
  return {
    city: read.place ?? "",
    work_mode: read.work_mode === "onsite" ? "on-site" : (read.work_mode ?? "unknown"),
    role_type: KINDS[read.kind],
    hours_per_week: read.hours_per_week,
    start: null,
    // A permanent job's months are its trial period or the experience it asks for.
    duration_months: read.kind === "full-time" || read.kind === "part-time" ? null : statedDurationMonths(words),
    german_required: german === null || german === "A1" ? "unknown" : german,
    english_required: "unknown",
    // The documents need a language; the reading says when the posting's own could not be told.
    posting_language: read.language ?? "en",
    must_haves: must.filter((m) => !isWish(m)),
    nice_to_haves: [...nice, ...must.filter(isWish)],
    responsibilities: tasks,
    screener: { who: "unknown", worries: [] },
    contact: null,
  };
}

function factsIn(given: GivenPosting): Omit<Reading, "must_haves"> {
  const line = given.text.split("\n").map((l) => PLACE_LINE.exec(l.trim())?.[1]).find((l) => l !== undefined);
  const modes = [given.place, given.title, line].map((w) => (w ? workModeIn(w) : null));
  return {
    place: (given.place && cityIn(given.place)) || (line ? cityIn(line) : null),
    work_mode: modes.find((m) => m !== null) ?? null,
    kind: given.kind ?? roleType(given),
    language: given.language ?? languageOf(given.text),
    hours_per_week: leastWeeklyHours(`${given.title}\n${given.text}`),
  };
}

/** What code could read of a posting, to be shown beside what was made from it. */
export function readingOf(given: GivenPosting): Reading {
  return { ...factsIn(given), must_haves: readPosting(given).must_haves.length };
}
