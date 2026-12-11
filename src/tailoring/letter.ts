// The paragraphs of an application's cover letter, as the user reads and edits them. Owns
// reading and rewriting the body blocks of cover-letter.content.yml, and putting a written
// letter in place of the selected one; whether the result is
// backed by the facts is the truth check's, and rendering it is the build's.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { CvData } from "../cv/data.ts";
import type { TextRef } from "../cv/types.ts";
import { dumpYaml, loadYaml } from "../cv/yaml.ts";
import type { Written } from "./writer.ts";

export interface Paragraph {
  index: number;
  heading: string;
  text: string;
}

type Block = { lib?: string | string[]; text?: string; slots?: Record<string, unknown>; heading?: string; logistics?: boolean };

/** The letter written from the profile, which stands before any selected one. */
const pageOf = (dataDir: string, folder: string): string => join(dataDir, "applications", folder, "cover-letter.json");
type Content = { meta: { lang: string; logistics_gaps?: string[] }; body: { blocks: Block[] } };

const fileOf = (dataDir: string, folder: string): string => join(dataDir, "applications", folder, "cover-letter.content.yml");

function contentOf(dataDir: string, folder: string): Content | null {
  if (existsSync(pageOf(dataDir, folder))) return JSON.parse(readFileSync(pageOf(dataDir, folder), "utf8")) as Content;
  const file = fileOf(dataDir, folder);
  if (!existsSync(file)) return null;
  const content = loadYaml(file) as Content;
  return Array.isArray(content?.body?.blocks) ? content : null;
}

const textOf = (data: CvData, lang: string, block: Block, where: string): string => data.textOf((block.lib != null ? block : block.text) as TextRef, lang, where);

/** The letter's paragraphs in order, or null when the application has no letter; throws when it cannot be read. */
export function readLetter(dataDir: string, folder: string): Paragraph[] | null {
  const content = contentOf(dataDir, folder);
  if (!content) return null;
  const data = new CvData(dataDir);
  const where = relative(dataDir, fileOf(dataDir, folder));
  return content.body.blocks.map((block, index) => ({ index, heading: block.heading ?? "", text: textOf(data, content.meta.lang, block, `${where}: body block ${index + 1}`) }));
}

/**
 * Writes the new wording of the given paragraphs, an empty one taking its paragraph out. A
 * paragraph keeps the library item it came from, so the truth check holds the wording to it.
 * Throws for a paragraph the letter does not have, or when none would be left.
 */
export function writeLetter(dataDir: string, folder: string, changes: { index: number; text: string }[]): void {
  const content = contentOf(dataDir, folder);
  if (!content) throw new Error("this application has no cover letter");
  const data = new CvData(dataDir);
  const wanted = new Map(changes.map((c) => [c.index, c.text.trim()]));
  for (const index of wanted.keys()) if (!content.body.blocks[index]) throw new Error(`the letter has no paragraph ${index}`);
  const blocks = content.body.blocks.flatMap((block, index) => {
    const text = wanted.get(index);
    if (text === undefined) return [block];
    if (text === "") return [];
    if (block.lib == null) return [{ ...block, text }];
    const { text: _old, ...plain } = block;
    return [text === textOf(data, content.meta.lang, plain, "the letter") ? plain : { ...plain, text }];
  });
  if (blocks.length === 0) throw new Error("a letter needs at least one paragraph");
  content.body.blocks = blocks;
  if (existsSync(pageOf(dataDir, folder))) writeFileSync(pageOf(dataDir, folder), JSON.stringify(content, null, 2));
  else writeFileSync(fileOf(dataDir, folder), dumpYaml(content));
}

/** Whether select made a cover letter for this application. */
export const hasLetter = (dataDir: string, folder: string): boolean => existsSync(fileOf(dataDir, folder));

/** The language select chose for this application's letter; throws without a letter. */
export function letterLanguage(dataDir: string, folder: string): "en" | "de" {
  const content = contentOf(dataDir, folder);
  if (!content) throw new Error("this application has no cover letter");
  return content.meta.lang === "de" ? "de" : "en";
}

/** The logistics paragraph select built for this application, with the gaps it found; throws without one. */
export function builtLogistics(dataDir: string, folder: string): { text: string; gaps: string[] } {
  const content = contentOf(dataDir, folder);
  const text = content?.body.blocks.find((b) => b.logistics)?.text;
  if (!content || !text) throw new Error("the selected letter has no logistics paragraph");
  return { text, gaps: content.meta.logistics_gaps ?? [] };
}

/** Replaces the selected letter's text with a written one, keeping its header, and puts the plan beside it; throws without a letter. */
export function putWrittenLetter(dataDir: string, folder: string, written: Written): void {
  const content = contentOf(dataDir, folder) as (Content & { recipient?: object; closing?: string; meta: { written?: boolean } }) | null;
  if (!content) throw new Error("this application has no cover letter");
  // The truth check reads this: written text is not made of library items.
  content.meta.written = true;
  content.recipient = { ...content.recipient, salutation_line: written.salutation };
  content.closing = written.closing;
  content.body.blocks = written.paragraphs.map((text) => (text === written.logistics ? { text, logistics: true } : { text }));
  writeFileSync(fileOf(dataDir, folder), dumpYaml(content));
  writeFileSync(join(dataDir, "applications", folder, "plan.md"), `# Plan\n\n${written.plan}\n`);
}

/** Takes the letter out, so that a build never sends one nothing was written for. */
export const dropLetter = (dataDir: string, folder: string): void => rmSync(fileOf(dataDir, folder), { force: true });
