// Voice samples: the approved library sentences, read as examples of the user's tone and level
// of detail. Owns which sentences count, merging repeated ones and what the writer is told about
// them; the library is read by CvData, and nothing here puts a sentence into a document.

import { CvData } from "../cv/data.ts";

export const LANGUAGES = ["en", "de"] as const;
export type Language = (typeof LANGUAGES)[number];

export interface VoiceSample {
  text: string;
  /** Every library id that holds this sentence. */
  ids: string[];
  kinds: string[];
}

export type VoiceSamples = Record<Language, VoiceSample[]>;

/** Headlines are not sentences, and logistics and permit wording is code's alone to write. */
const counts = (kind: string): boolean => kind !== "headline" && kind !== "letter-logistics" && kind !== "letter-permit";

/** The approved sentences of each language, one per distinct text; throws when the library cannot be read. */
export function voiceSamples(dataDir: string): VoiceSamples {
  const found: Record<Language, Map<string, VoiceSample>> = { en: new Map(), de: new Map() };
  for (const item of new CvData(dataDir).library().items.values()) {
    if (!item.approved || !counts(item.kind)) continue;
    for (const language of LANGUAGES) {
      const text = String(item[language] ?? "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const sample = found[language].get(text) ?? { text, ids: [], kinds: [] };
      sample.ids.push(item.id);
      if (!sample.kinds.includes(item.kind)) sample.kinds.push(item.kind);
      found[language].set(text, sample);
    }
  }
  return { en: [...found.en.values()], de: [...found.de.values()] };
}

// A few show a voice; a whole library would crowd out the facts and the posting.
const SHOWN = 8;
// Letter paragraphs are closest to what is being written.
const rank = ({ kinds }: VoiceSample): number => (kinds.some((k) => k.startsWith("letter-")) ? 0 : kinds.includes("summary") ? 1 : 2);

/** The writer prompt's section on the user's voice, or nothing without a sample. */
export function voiceSection(samples: VoiceSample[]): string {
  if (samples.length === 0) return "";
  const shown = [...samples].sort((a, b) => rank(a) - rank(b)).slice(0, SHOWN);
  return `## How the candidate writes

Tone examples, not material: sentences the candidate wrote before. Match their voice and level of
detail. Never copy or reword one of them, and take no claim, number or name from them: every claim
still comes from the facts above.

${shown.map((s) => `- ${s.text}`).join("\n")}

`;
}
