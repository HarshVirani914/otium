// The shape of a written cover letter and its claim map, as an application keeps it. Holds types
// only; the letter itself is written from a base CV (from-base.ts).

/** One claim of a written text and the ids of what it rests on. */
export interface Claim {
  /** The words as the text says them. */
  text: string;
  /** "story/fact", "brief/N", "profile", "posting" or "logistics". */
  from: string[];
}

export interface Written {
  plan: string;
  /** The whole letter, greeting to closing. */
  letter: string;
  salutation: string;
  paragraphs: string[];
  closing: string;
  /** The paragraph among them that code built and the writer did not write. */
  logistics: string | null;
  /** The claim map of the writer's own text; empty when it gave none. */
  claims: Claim[];
  /** Every story and fact the writer was given, at the version it read. */
  stories: { id: string; version: number; facts: string[] }[];
}
