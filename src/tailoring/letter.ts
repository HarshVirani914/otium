// The paragraphs of an application's cover letter, as the user reads them. Owns reading
// cover-letter.json, which select writes from an approved base CV; rendering it is the build's.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Paragraph {
  index: number;
  heading: string;
  text: string;
}

/** The letter's paragraphs in order, or null when the application has no letter; throws when it cannot be read. */
export function readLetter(dataDir: string, folder: string): Paragraph[] | null {
  const file = join(dataDir, "applications", folder, "cover-letter.json");
  if (!existsSync(file)) return null;
  const { body } = JSON.parse(readFileSync(file, "utf8")) as { body: { blocks: { heading?: string; text: string }[] } };
  return body.blocks.map((block, index) => ({ index, heading: block.heading ?? "", text: block.text }));
}
