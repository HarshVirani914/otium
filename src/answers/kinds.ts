// What kind of answer a form question wants, and which kinds the agent may write itself. Decides
// from the question's wording, the control the page shows and the value; owns the consent rules.
// It looks nothing up and records nothing: the answer bank, the profile and the checks do that.

export type Kind = "consent" | "yes_no" | "number" | "date" | "choice" | "free_text";
export const CONTROLS = ["text", "textarea", "select", "radio", "checkbox"] as const;
export type Control = (typeof CONTROLS)[number];

const YES_NO = /^(?:yes|no|ja|nein|oui|non|true|false|y|n)$/i;
const NUMBER = /^[\d\s.,]+(?:\s*(?:%|k|eur|€|\$|years?|jahre?n?|hours?|stunden|h))?$/i;
const DATE = /^(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}(?:-\d{2})?|immediate(?:ly)?|sofort|asap)$/i;
const NUMBER_LABEL = /\b(years?|jahre?n?|salary|gehalt|vergütung|notice|kündigungsfrist|hours|stunden|wochenstunden|expected|erwartung|age|alter|how many|wie viele|rate|tagessatz)\b/i;
const DATE_LABEL = /\b(start date|starting date|earliest start|available (?:from|since)|availability|eintritt\w*|startdatum|beginn|verfügbar\w*|date of birth|geburtsdatum|graduation|abschluss\w*)\b/i;
const YES_NO_LABEL = /^(?:do|does|did|are|is|have|has|can|could|will|would|hast|hat|bist|bin|haben|besitzen|können|sind|möchten|willst|do you|are you)\b/i;
/** Questions a motivation, a note or an open invitation to add something: the agent may answer them from the letter. */
const MOTIVATION = /\b(why (?:do you|would you|are you|us|this|our)|warum|motivation|cover (?:letter|note)|anschreiben|anything else|something else|additional (?:information|comments?|details)|further (?:information|comments?)|sonstiges|weitere\w*|bemerkung\w*|anmerkung\w*|message to|nachricht an|tell us (?:about|why)|what (?:attracts|excites|interests) you|was reizt)\b/i;

/** The kind of answer a question wants. */
export function kindOf(field: string, value: string, control: Control | undefined, options: string[] | undefined): Kind {
  const v = value.trim();
  // The label decides, not the control the agent reports: a consent reported as text is still one.
  if (control === "checkbox" || (CONSENT_LABEL.test(field) && TICK_VALUE.test(v))) return "consent";
  if (options && options.length > 0 || control === "select" || control === "radio") return YES_NO.test(v) && (!options || options.length <= 3) ? "yes_no" : "choice";
  if (YES_NO.test(v)) return "yes_no";
  if (DATE.test(v) || DATE_LABEL.test(field)) return "date";
  if (NUMBER.test(v) || NUMBER_LABEL.test(field)) return "number";
  if (YES_NO_LABEL.test(field.trim()) && v.length <= 12) return "yes_no";
  return "free_text";
}

/** Whether a free-text question is one the agent may answer in its own words. */
export const isMotivationQuestion = (field: string): boolean => MOTIVATION.test(field);

export type ConsentKind = "processing" | "talent_pool" | "marketing" | "other";

const MARKETING = /\b(newsletter|marketing|job alerts?|jobalarm|stellenangebote per|whatsapp|promotional|werbe\w*|angebote)\b/i;
const TALENT_POOL = /\b(talent[- ]?pool|talentpool|talent community|future (?:positions|opportunities|vacancies)|other (?:positions|vacancies|roles)|weitere (?:stellen|positionen)|bewerberpool|keep (?:my|your) (?:profile|data|application) (?:on file|for)|speicher\w* (?:meine|ihre) (?:daten|bewerbung))\b/i;
const PROCESSING = /\b(process\w* (?:of )?(?:my )?(?:personal )?data|data processing|privacy (?:policy|notice|statement)|datenschutz\w*|verarbeitung (?:meiner|ihrer)? ?(?:personenbezogenen )?daten|verarbeitet werden)\b/i;
/** A consent that reaches beyond this application: other parties, other countries, checks on the person. Always the user's. */
const BEYOND = /\b(third[- ]part\w*|transfers?|transferr\w*|shar\w*|disclos\w*|background (?:checks?|screening)|partners?|affiliates?|subsidiar\w*|group compan\w*|abroad|outside|countries|country|drittland|dritte\w*|weitergabe|übermittl\w*|weitergeleitet)\b/i;
const TERMS = /\b(terms|conditions|agb|nutzungsbedingungen|bedingungen|agreement|vereinbarung|declaration|erklärung)\b/i;

/** Which consent a checkbox's label asks for. Marketing is checked first, so a label that names both is a marketing one. */
export function consentOf(label: string): ConsentKind {
  if (MARKETING.test(label)) return "marketing";
  if (BEYOND.test(label)) return "other";
  if (TALENT_POOL.test(label)) return "talent_pool";
  if (PROCESSING.test(label) && !TERMS.test(label)) return "processing";
  return "other";
}

const CONSENT_LABEL = new RegExp(`${MARKETING.source}|${TALENT_POOL.source}|${PROCESSING.source}|${TERMS.source}`, "i");
/** Whether a text asks for or gives a consent, of any kind, also as part of something else. */
export const speaksOfConsent = (text: string): boolean => CONSENT_LABEL.test(text) || BEYOND.test(text) || /\b(?:agree|accept|consent|stimme|akzeptiere|einwillig\w*|einverstanden)\b/i.test(text);
/** A value that answers a tick box: ticked or not, yes or no. */
const TICK_VALUE = /^(?:not\s+|un)?(?:ticked|checked|selected|accepted|agreed)$|^(?:yes|no|ja|nein|true|false|on|off)$/i;
const TICKED = /^(?:ticked|checked|yes|ja|true|on|an|ausgewählt|selected|accepted|agreed)$/i;
export const isTicked = (value: string): boolean => TICKED.test(value.trim());
