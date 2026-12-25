// The three things Otium does, each of which the user can switch off: finding jobs, writing
// documents and sending applications. Owns their names and the words for one that is off; what
// being off holds back is each module's own business.

export const PARTS = ["search", "tailor", "apply"] as const;
export type Part = (typeof PARTS)[number];

const NAMES: Record<Part, string> = { search: "Finding jobs", tailor: "Writing CVs and letters", apply: "Sending applications" };

/** That a part is switched off and what to do about it, by the settings as they are now; null while it is on. */
export function partOff(settings: { get(key: string): unknown }, part: Part): { what: string; fix: string } | null {
  return settings.get(`pipeline.parts.${part}`) === false ? offWords(part) : null;
}

export const offWords = (part: Part): { what: string; fix: string } => ({ what: `${NAMES[part]} is switched off.`, fix: "Switch it on in Settings." });
