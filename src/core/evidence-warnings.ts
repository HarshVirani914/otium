// Where the evidence is weak: numbers with no source, skills no fact backs, facts that repeat
// each other and stories with no facets. Reads the evidence store and says what to look at;
// it changes nothing and no warning refuses a save.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { listStories, skillsWithEvidence, storyOf, type Story } from "./evidence.ts";
import { listFacts, PROFILE } from "./facts.ts";

export const storyWarningShape = z.strictObject({
  kind: z.enum(["number_without_source", "unbacked_skill", "near_duplicate", "no_facets"]),
  /** The story it is about; null for a skill, which no story names. */
  story: z.string().nullable(),
  /** The facts it is about, by id. */
  facts: z.array(z.string()),
  skill: z.string().nullable(),
  text: z.string(),
});
export type StoryWarning = z.output<typeof storyWarningShape>;

/** The share of words two facts must have in common to count as saying nearly the same. */
const ALIKE = 0.75;

const FILLER = new Set("a an and are as at be by for from in is it its of on or that the their them they this to was were which with".split(" "));

const words = (says: string): Set<string> => new Set((says.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []).filter((w) => !FILLER.has(w)));

const numbers = (set: Set<string>): string => [...set].filter((w) => /\d/.test(w)).sort().join(" ");

function nearlySame(a: Set<string>, b: Set<string>): boolean {
  // Two sentences that differ only in a number report two different things.
  if (numbers(a) !== numbers(b)) return false;
  const both = [...a].filter((w) => b.has(w)).length;
  const either = a.size + b.size - both;
  return either > 0 && both / either >= ALIKE;
}

function ofStory(story: Story): StoryWarning[] {
  const about = (kind: StoryWarning["kind"], facts: string[], text: string): StoryWarning => ({ kind, story: story.id, facts, skill: null, text });
  const found: StoryWarning[] = story.facets.length > 0 ? [] : [about("no_facets", [], "This story has no facets, so nothing says in which ways it can be told.")];
  for (const f of story.facts) {
    if (f.number && !f.number.source) found.push(about("number_without_source", [f.id], `The number ${f.number.value} has no source.`));
  }
  const said = story.facts.map((f) => ({ ...f, words: words(f.says) }));
  said.forEach((a, i) => {
    for (const b of said.slice(i + 1)) {
      if (nearlySame(a.words, b.words)) found.push(about("near_duplicate", [a.id, b.id], `Two facts say nearly the same: “${a.says}” and “${b.says}”`));
    }
  });
  return found;
}

/** Every warning about the newest version of each story, then the skills nothing backs; no skill warning without a profile. */
export function storyWarnings(db: DatabaseSync): StoryWarning[] {
  const stories = listStories(db).flatMap(({ id }) => ofStory(storyOf(db, id).story));
  // With no story kept, every skill would be unbacked, which says nothing.
  if (listStories(db).length === 0 || !listFacts(db).some((f) => f.path === PROFILE)) return stories;
  const skills = skillsWithEvidence(db)
    .filter((s) => s.evidence === "listed_only")
    .map((s): StoryWarning => ({ kind: "unbacked_skill", story: null, facts: [], skill: s.skill, text: `No fact backs the skill ${s.skill}.` }));
  return [...stories, ...skills];
}
