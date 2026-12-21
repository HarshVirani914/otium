// The skill and tool words of a posting, and which of them a base CV backs. Found by shape (a
// name written like a tool, or an item of a list of single words) and by the user's own terms, so
// that no list of known tools is needed for any one field. Owns extraction only; what a letter may
// claim is checks.ts's.

const LEGAL = new Set(["GMBH", "MBH", "AG", "SE", "KG", "UG", "LTD", "INC", "LLC", "BV", "GBR", "EV", "CEO", "CTO", "CFO", "EU", "USA", "UK", "ASAP", "FAQ", "AGB", "PDF", "MWD", "MFD", "FTE"]);

const WORD = /[\p{L}\p{N}][\p{L}\p{N}+#.\-]*[\p{L}\p{N}+#]|[\p{L}\p{N}]/gu;

/** A language level (B2, C1) or a unit of size or measure (20 MB, 5 km): shaped like a tool but not a skill. */
const NOISE = /^(?:[ABC][12]|\d*(?:[KMGT]B|KG|KM|CM|MM|PCS|EUR|USD|PA|FTE))$/i;

/** A word written as a tool is: all capitals, camel case, letters with digits, ending in ++ or #, or ending in .js. */
function toolLike(word: string): boolean {
  if (NOISE.test(word) || /^(?:gmbh|mbh)$/i.test(word) || (LEGAL.has(word) && !/[a-z]/.test(word))) return false;
  if (/^[A-Z]{2,}\d*$/.test(word)) return true;
  if (/^[A-Z]?[a-z]+[A-Z][A-Za-z0-9]*$/.test(word)) return true;
  if (/[A-Za-z]/.test(word) && /\d/.test(word) && !/^\d/.test(word)) return true;
  return /(\+\+|#)$/.test(word) || /\.js$/i.test(word);
}

/** Items of the lines that are lists of single words ("Requirements: Python, Docker, Kubernetes"). */
function listItems(posting: string): string[] {
  const out: string[] = [];
  for (const line of posting.split("\n")) {
    const items = line.replace(/^[^:]{0,40}:/, "").split(/[,;/•·|]/).map((s) => s.replace(/[.()]/g, " ").trim()).filter(Boolean);
    if (items.length < 3) continue;
    for (const item of items) if (/^[\p{Lu}][\p{L}\p{N}+#.\-]{2,24}$/u.test(item)) out.push(item);
  }
  return out;
}

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, term: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(term)}(?![\\p{L}\\p{N}])`, "iu").test(text);

export interface Keywords {
  /** What the posting asks for, in the posting's spelling. */
  asked: string[];
  /** Those of them the base backs: its skills or its lines say them. */
  found: string[];
  /** Words a letter or summary may not claim unless the base backs them. */
  claimable: string[];
}

/**
 * The keywords of a posting. `known` is the user's own terms (profile and base skills): one the
 * posting names in any case counts. `quiet` are names of places and the company, which a list can
 * hold but a skill is not; `lang` "de" skips lists, whose items are capitalised nouns there.
 */
export function keywordsOf(posting: string, known: string[], baseText: string, quiet: string[], lang: "en" | "de"): Keywords {
  const tools = [...posting.matchAll(WORD)].map((m) => m[0].replace(/\.$/, "")).filter(toolLike);
  const lists = lang === "de" ? [] : listItems(posting);
  const own = known.filter((k) => k.length > 1 && mentions(posting, k));
  const skip = new Set(quiet.flatMap((q) => q.toLowerCase().split(/[\s,]+/)).filter(Boolean));
  const seen = new Set<string>();
  const asked: string[] = [];
  for (const w of [...tools, ...own, ...lists]) {
    const key = w.toLowerCase();
    if (seen.has(key) || skip.has(key)) continue;
    seen.add(key);
    asked.push(own.find((k) => k.toLowerCase() === key) ?? w);
  }
  const found = asked.filter((k) => mentions(baseText, k));
  return { asked, found, claimable: [...new Set([...tools, ...own, ...lists].filter((w) => !skip.has(w.toLowerCase())))] };
}
