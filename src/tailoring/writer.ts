// The writer step: puts the profile, the stories and the posting into the writer's prompt, and
// reads its answer back as a plan and a letter. It owns the prompt and the answer's form; it
// calls no model of its own, checks no claim and writes no file.

import { readFileSync } from "node:fs";
import { stringify } from "yaml";

import type { Story } from "../core/evidence.ts";

export interface Given {
  /** The profile as text, without the details meant for forms only. */
  profile: string;
  stories: { version: number; story: Story }[];
  posting: string;
}

export interface Written {
  plan: string;
  /** The whole letter, greeting to closing. */
  letter: string;
  salutation: string;
  paragraphs: string[];
  closing: string;
  /** Every story and fact the writer was given, at the version it read. */
  stories: { id: string; version: number; facts: string[] }[];
}

const CLOSING = /^(mit freundlichen grüßen|freundliche grüße|viele grüße|beste grüße|best regards|kind regards|sincerely|best wishes)\b/i;

/** The prompt for one letter. */
export function writerPrompt({ profile, stories, posting }: Given): string {
  const parts: Record<string, string> = {
    profile: profile.trim(),
    stories: stories.map(({ story: { absences: _, ...story } }) => stringify(story, { lineWidth: 0 }).trim()).join("\n\n---\n\n"),
    must_not_claim: stories.flatMap(({ story }) => story.absences.map((a) => `- ${story.id}: ${a}`)).join("\n") || "(none listed)",
    posting: posting.trim(),
  };
  const template = readFileSync(new URL("./writer-prompt.md", import.meta.url), "utf8");
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => parts[key] ?? whole);
}

/** Writes one letter with `ask`; throws when the answer holds no letter of a greeting, paragraphs and a closing. */
export async function writeFromEvidence(given: Given, ask: (prompt: string) => Promise<string>): Promise<Written> {
  const answer = await ask(writerPrompt(given));
  const split = answer.search(/^\s*LETTER:\s*$/m);
  if (split < 0) throw new Error(`the writer's answer has no LETTER: section: ${answer.slice(0, 200)}`);
  const plan = answer.slice(0, split).replace(/^\s*PLAN:\s*/m, "").trim();
  const blocks = answer.slice(split).replace(/^\s*LETTER:\s*/m, "").trim().split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  // A signature under the closing is dropped: the build prints the name itself.
  const end = blocks.findLastIndex((p) => CLOSING.test(p));
  const salutation = blocks[0] ?? "";
  if (end < 2 || salutation.includes("\n") || salutation.length > 120) throw new Error("the writer's letter is not a greeting, its paragraphs and a closing, each separated by an empty line");
  const closing = blocks[end]!.split("\n")[0]!.trim();
  const paragraphs = blocks.slice(1, end).map((p) => p.replace(/\s+/g, " "));
  return {
    plan,
    letter: [salutation, ...paragraphs, closing].join("\n\n"),
    salutation,
    paragraphs,
    closing,
    stories: given.stories.map(({ version, story }) => ({ id: story.id, version, facts: story.facts.map((f) => f.id) })),
  };
}
