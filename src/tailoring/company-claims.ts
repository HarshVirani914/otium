// Which statements a letter's claims about the company could rest on: the points of the company
// brief and the sentences of the posting. It owns the shortlist by shared words. Whether a
// source says the claim is the judge's to decide, also for a claim no statement shares words
// with: a true claim can be worded or written in a language far from its source.

import type { BriefPoint } from "./brief.ts";
import { companyClaims } from "./checks.ts";

export interface CompanyClaim {
  claim: string;
  /** The statements that share its words, best first; empty when none does. */
  statements: { id: string; text: string }[];
}

const MOST = 3;
// Words that any sentence to or about a company has, so sharing one shows nothing.
const ANYWHERE = new Set(["company", "their", "there", "about", "which", "where", "would", "could", "should", "across", "within", "through", "looking", "ihrem", "ihren", "ihrer", "unser", "unsere", "unternehmen", "werden", "einem", "einer", "eines"]);

/** The first six letters of each telling word, so that a plural or an ending still matches. */
function stems(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((w) => w.length >= 5 && !ANYWHERE.has(w)).map((w) => w.slice(0, 6)));
}

/** Every claim about the company in `text`, each with the statements it could rest on. */
export function shortlistClaims(text: string, company: string, brief: BriefPoint[], posting: string): CompanyClaim[] {
  const named = stems(company);
  const statements = [...brief.map((p) => ({ id: p.id, text: p.text })), ...posting.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim()).map((s) => ({ id: "posting", text: s.trim() }))].map((s) => ({ ...s, stems: stems(s.text) }));
  return companyClaims(text, company).map((claim) => {
    const words = [...stems(claim)].filter((w) => !named.has(w));
    // A sentence with no telling word ("Your work interests me.") states nothing to trace.
    if (words.length === 0) return { claim, statements: [{ id: "posting", text: "(the sentence states no fact)" }] };
    const scored = statements.map((s) => ({ s, shared: words.filter((w) => s.stems.has(w)).length })).filter((x) => x.shared > 0);
    return { claim, statements: scored.sort((a, b) => b.shared - a.shared).slice(0, MOST).map(({ s }) => ({ id: s.id, text: s.text })) };
  });
}
