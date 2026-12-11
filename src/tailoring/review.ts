// The review step: asks a model once about everything the word-matching checks marked in a
// written letter and CV, and applies what it says. It owns which checks may be overruled, the
// prompt and the answer's form; it calls no model of its own.

import { readFileSync } from "node:fs";
import { stringify } from "yaml";
import { z } from "zod";

import type { Story } from "../core/evidence.ts";
import type { CvCheck, LetterCheck } from "./checks.ts";

// A number no source holds and a claim the user ruled out are never a matter of wording, and a
// CV line must name facts that exist. No model may wave these through.
const FINAL: ReadonlySet<CvCheck["check"]> = new Set(["numbers", "absences", "trace"]);

export const isFinal = (check: CvCheck["check"]): boolean => FINAL.has(check);

export interface Mark {
  where: "cover letter" | "CV";
  check: CvCheck["check"];
  message: string;
}

/** The failures a review may overrule or repair, in the order the checks gave them. */
export function marksOf(letter: LetterCheck[], cv: CvCheck[]): Mark[] {
  const of = (where: Mark["where"], checks: CvCheck[]): Mark[] => checks.filter((c) => !isFinal(c.check)).flatMap((c) => c.failures.map((message) => ({ where, check: c.check, message })));
  return [...of("cover letter", letter), ...of("CV", cv)];
}

const answerShape = z.object({
  marks: z.array(z.object({ n: z.number().int(), verdict: z.enum(["fine", "rewrite", "hold"]), reason: z.string().default(""), old: z.string().optional(), new: z.string().optional() })),
});

export type Judged = Mark & { verdict: "fine" | "rewrite" | "hold"; reason: string; old?: string; new?: string };

export interface Reviewed {
  profile: string;
  stories: Story[];
  posting: string;
  /** The letter and CV as written, as one text. */
  text: string;
}

export function reviewPrompt({ profile, stories, posting, text }: Reviewed, marks: Mark[]): string {
  const parts: Record<string, string> = {
    facts: [profile.trim(), ...stories.map(({ absences: _, ...story }) => stringify(story, { lineWidth: 0 }).trim())].join("\n\n"),
    never: stories.flatMap((s) => s.absences.map((a) => `- ${a}`)).join("\n") || "(nothing listed)",
    posting: posting.trim(),
    text,
    marks: marks.map((m, i) => `${i + 1}. In the ${m.where}: ${m.message}`).join("\n"),
  };
  const template = readFileSync(new URL("./review-prompt.md", import.meta.url), "utf8");
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => parts[key] ?? whole);
}

/**
 * A verdict for every mark, from one call. A mark the answer leaves out is held, as is a
 * rewrite whose sentence is not in the text. Throws when the call fails or the answer is not
 * in the asked form.
 */
export async function reviewMarks(given: Reviewed, marks: Mark[], ask: (prompt: string) => Promise<string>): Promise<Judged[]> {
  const answer = await ask(reviewPrompt(given, marks));
  let said: z.infer<typeof answerShape>;
  try {
    // A model may fence the JSON or say a word around it.
    said = answerShape.parse(JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)));
  } catch {
    throw new Error(`the review's answer is not in the asked form: ${answer.slice(0, 200)}`);
  }
  return marks.map((mark, i) => {
    const found = said.marks.find((m) => m.n === i + 1);
    if (!found) return { ...mark, verdict: "hold", reason: "the review said nothing about it" };
    if (found.verdict === "rewrite" && !(found.old && found.new && given.text.includes(found.old))) {
      // Several marks may share a sentence, which an earlier rewrite already covers.
      const covered = said.marks.some((m) => m.verdict === "rewrite" && m.old !== undefined && m.new && given.text.includes(m.old) && found.old === m.old);
      if (!covered) return { ...mark, verdict: "hold", reason: "the rewrite does not match a sentence of the text" };
    }
    return { ...mark, verdict: found.verdict, reason: found.reason, ...(found.old ? { old: found.old } : {}), ...(found.new ? { new: found.new } : {}) };
  });
}

/** The text with every rewrite applied, the first one of a sentence winning. */
export function rewritten(text: string, judged: Judged[]): string {
  return judged.reduce((out, j) => (j.verdict === "rewrite" && j.old && j.new ? out.replace(j.old, () => j.new!) : out), text);
}
