// The names a skill of the profile is recognised by. Owns that reading; whether a posting or a letter
// names one is its callers'.

export class ProfileSkillsError extends Error {}

/** The names a skill goes by, lowercased: as written and without its detail ("AWS (S3, …)" -> "aws"). */
export function skillForms(entry: string): string[] {
  const short = entry.replace(/\s*\(.*\)$/, "").replace(/\s+\d.*$/, "").trim().toLowerCase();
  return short.length > 1 ? [entry.toLowerCase(), short] : [entry.toLowerCase()];
}
