// The verifier step: asks a model, one claim at a time, whether the sources a claim names
// support it. It owns which claims of a written letter and CV are asked about, the prompt and
// the answer's form; it calls no model of its own and does not decide what an unsupported claim
// or a failed call does to the job.

import { readFileSync } from "node:fs";
import { stringify } from "yaml";
import { z } from "zod";

import type { Story } from "../core/evidence.ts";
import type { BriefPoint } from "./brief.ts";
import type { WrittenCv } from "./cv-writer.ts";
import type { Claim } from "./writer.ts";

/** One claim as the verifier is asked about it: the words, and the sources its claim map names with what each says. */
export interface Asked {
  where: "cover letter" | "CV";
  text: string;
  from: string[];
  sources: string[];
  /** The paragraph the words stand in, so that "it" and "both" can be told; empty for a CV line. */
  context: string;
}

export interface ClaimVerdict {
  where: Asked["where"];
  claim: string;
  from: string[];
  supported: boolean;
  reason: string;
}

export interface Texts {
  profile: string;
  stories: Story[];
  posting: string;
  logistics?: string;
  /** The company brief, whose points a claim about the company may name. */
  brief?: BriefPoint[];
  /** The letter's paragraphs and claim map; absent without a cover letter. */
  paragraphs?: string[];
  claims?: Claim[];
  cv: WrittenCv;
}

/** A fact with the story it belongs to, whose employer and dates a claim may not swap for another's. */
function factSource(story: Story, fact: Story["facts"][number]): string {
  const { facts: _, absences: __, ...about } = story;
  return stringify({ ...about, fact }, { lineWidth: 0 }).trim();
}

/** Every claim of a written letter and CV, each with its own sources and nothing else. */
export function claimsToVerify({ profile, stories, posting, logistics, brief = [], paragraphs = [], claims = [], cv }: Texts): Asked[] {
  const known = new Map<string, string>([["profile", profile], ["posting", posting]]);
  if (logistics) known.set("logistics", logistics);
  for (const point of brief) known.set(point.id, point.text);
  for (const story of stories) for (const fact of story.facts) known.set(`${story.id}/${fact.id}`, factSource(story, fact));
  const asked = (where: Asked["where"], text: string, from: string[], context = ""): Asked => ({
    where,
    text,
    from,
    context,
    sources: from.flatMap((id) => (known.has(id) ? [`=== ${id}\n${known.get(id)!.trim()}`] : [])),
  });
  return [
    ...claims.map((c) => asked("cover letter", c.text, c.from, paragraphs.find((p) => p.includes(c.text)))),
    // A summary says what the user is, which the profile holds and no single fact does.
    asked("CV", cv.summary.text, [...cv.summary.facts, "profile"]),
    ...cv.sections.flatMap((s) => s.bullets.map((line) => asked("CV", line.text, line.facts))),
  ];
}

export function verifierPrompt({ text, sources, context }: Pick<Asked, "text" | "sources" | "context">, mustNotClaim: string[]): string {
  const parts: Record<string, string> = {
    sources: sources.join("\n\n") || "(none)",
    must_not_claim: mustNotClaim.map((m) => `- ${m}`).join("\n") || "(none listed)",
    claim: text,
    context: context || "(none: the sentence stands alone)",
  };
  const template = readFileSync(new URL("./verifier-prompt.md", import.meta.url), "utf8");
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => parts[key] ?? whole);
}

const answerShape = z.object({ supported: z.boolean(), reason: z.string() });

/** The verifier's yes or no on one claim; throws when the answer is neither. */
export function readVerdict(answer: string): z.infer<typeof answerShape> {
  try {
    // A model may fence the JSON or say a word around it.
    return answerShape.parse(JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)));
  } catch {
    throw new Error(`the verifier's answer is not a verdict: ${answer.slice(0, 200)}`);
  }
}

/** How many claims are asked about at once; an endpoint on a small machine serves few. */
const AT_ONCE = 4;

/**
 * A verdict for every claim, each asked in a call of its own. Throws on the first call that
 * fails or answers with no verdict, and asks no further: a claim nobody read is not a pass.
 */
export async function verifyClaims(claims: Asked[], mustNotClaim: string[], ask: (prompt: string) => Promise<string>): Promise<ClaimVerdict[]> {
  const verdicts = new Array<ClaimVerdict>(claims.length);
  let next = 0;
  let failed = false;
  const worker = async (): Promise<void> => {
    while (!failed && next < claims.length) {
      const at = next++;
      const claim = claims[at]!;
      try {
        const verdict = readVerdict(await ask(verifierPrompt(claim, mustNotClaim)));
        verdicts[at] = { where: claim.where, claim: claim.text, from: claim.from, ...verdict };
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, claims.length) }, worker));
  return verdicts;
}
