// The writer step for the CV: puts the profile, the stories, the posting and the CV's sections
// into its prompt, and reads the answer back as a summary and bullets, each with the facts it
// rests on. It owns the prompt and the answer's form; it calls no model, checks no claim and
// writes no file.

import { readFileSync } from "node:fs";
import { stringify } from "yaml";
import { z } from "zod";

import type { Given } from "./writer.ts";

/** A sentence of the CV and the facts it rests on, each as `story/fact`. */
export interface Line {
  text: string;
  facts: string[];
}

export interface WrittenCv {
  summary: Line;
  sections: { story: string; bullets: Line[] }[];
}

/** A part of the CV that takes bullets: the story they come from, what its heading says, and how many fit. */
export interface Section {
  story: string;
  heading: string;
  bullets: number;
}

export interface CvGiven extends Pick<Given, "profile" | "stories" | "posting"> {
  lang: "en" | "de";
  sections: Section[];
}

const line = z.object({
  text: z.string().transform((t) => t.replace(/\s+/g, " ").trim()).pipe(z.string().min(1)),
  // Missing facts are for the checks to report, with the sentence that lacks them.
  facts: z.array(z.string()).default([]),
});
const answerShape = z.object({ summary: line, sections: z.array(z.object({ story: z.string(), bullets: z.array(line) })).default([]) });

/** The prompt for one CV. */
export function cvPrompt({ profile, stories, posting, lang, sections }: CvGiven): string {
  const parts: Record<string, string> = {
    profile: profile.trim(),
    stories: stories.map(({ story: { absences: _, ...story } }) => stringify(story, { lineWidth: 0 }).trim()).join("\n\n---\n\n"),
    must_not_claim: stories.flatMap(({ story }) => story.absences.map((a) => `- ${story.id}: ${a}`)).join("\n") || "(none listed)",
    posting: posting.trim(),
    language: lang === "de" ? "German" : "English",
    sections: sections.map((s) => `- story \`${s.story}\` (${s.heading}): at most ${s.bullets} bullet${s.bullets === 1 ? "" : "s"}`).join("\n") || "(none: write the summary only)",
  };
  const template = readFileSync(new URL("./cv-writer-prompt.md", import.meta.url), "utf8");
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => parts[key] ?? whole);
}

/** Writes one CV's summary and bullets with `ask`; throws when the answer lacks the summary or a section's bullets. */
export async function writeCvFromEvidence(given: CvGiven, ask: (prompt: string) => Promise<string>): Promise<WrittenCv> {
  const answer = await ask(cvPrompt(given));
  let parsed: z.output<typeof answerShape>;
  try {
    // A model may fence the JSON or say a word around it.
    parsed = answerShape.parse(JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)));
  } catch {
    throw new Error(`the writer's answer is not a summary and sections as JSON: ${answer.slice(0, 200)}`);
  }
  const sections = given.sections.map(({ story, bullets }) => {
    const found = parsed.sections.find((s) => s.story === story)?.bullets.slice(0, bullets) ?? [];
    if (found.length === 0) throw new Error(`the writer wrote no bullet for the story ${story}`);
    return { story, bullets: found };
  });
  return { summary: parsed.summary, sections };
}
