// The writer step: puts the profile, the stories and the posting into the writer's prompt, and
// reads its answer back as a plan and a letter. It owns the prompt and the answer's form; it
// calls no model of its own, checks no claim and writes no file.

import { readFileSync } from "node:fs";
import { stringify } from "yaml";

import type { Story } from "../core/evidence.ts";
import { voiceSection, type VoiceSample } from "./voice.ts";

export interface Given {
  /** The profile as text, without the details meant for forms only. */
  profile: string;
  stories: { version: number; story: Story }[];
  posting: string;
  /** Sentences in the letter's language that show the user's tone; never material. */
  voice?: VoiceSample[];
  /** The logistics paragraph code built for this job; absent outside an application, where the writer writes them. */
  logistics?: { text: string; gaps: string[] };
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
  /** Every story and fact the writer was given, at the version it read. */
  stories: { id: string; version: number; facts: string[] }[];
}

const CLOSING = /^(mit freundlichen grüßen|freundliche grüße|viele grüße|beste grüße|best regards|kind regards|sincerely|best wishes)\b/i;

/** What the writer is told about the logistics, in the rules and again where the letter ends. */
function logisticsParts(logistics: Given["logistics"]): Record<string, string> {
  if (!logistics) {
    return { logistics_rule: "Logistics (start date, hours, location, permit) come from the profile and the posting.", logistics_ending: "End with the logistics in one short paragraph and a closing line." };
  }
  const gaps = logistics.gaps.length
    ? `\n  Where the candidate falls short of the posting:\n${logistics.gaps.map((g) => `  - ${g}`).join("\n")}\n  You may frame this in a sentence of your own, honestly and without apology, saying what the\n  candidate can do within it. Do not repeat the dates, hours or places.`
    : "";
  return {
    logistics_rule: "Start date, hours, location, work permit and availability are not yours to write. Code adds them.",
    logistics_ending: `This paragraph is added word for word after your last one, before the closing:\n\n  ${logistics.text}\n\n  Do not repeat, reword or add to it anywhere in the letter. End your text with a closing line.${gaps}`,
  };
}

/** The prompt for one letter. */
export function writerPrompt({ profile, stories, posting, voice = [], logistics }: Given): string {
  const parts: Record<string, string> = {
    profile: profile.trim(),
    stories: stories.map(({ story: { absences: _, ...story } }) => stringify(story, { lineWidth: 0 }).trim()).join("\n\n---\n\n"),
    must_not_claim: stories.flatMap(({ story }) => story.absences.map((a) => `- ${story.id}: ${a}`)).join("\n") || "(none listed)",
    voice_samples: voiceSection(voice),
    posting: posting.trim(),
    ...logisticsParts(logistics),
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
  const own = blocks.slice(1, end).map((p) => p.replace(/\s+/g, " "));
  const logistics = given.logistics?.text ?? null;
  // A writer that copied the paragraph anyway must not make the letter say it twice.
  const paragraphs = logistics ? [...own.filter((p) => p !== logistics), logistics] : own;
  return {
    plan,
    letter: [salutation, ...paragraphs, closing].join("\n\n"),
    salutation,
    paragraphs,
    closing,
    logistics,
    stories: given.stories.map(({ version, story }) => ({ id: story.id, version, facts: story.facts.map((f) => f.id) })),
  };
}
