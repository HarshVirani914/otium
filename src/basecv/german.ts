// The German version of a base CV: which of its lines need one, how the writer role is asked for
// them, and what code checks in the answer. The user approves the German lines with the base CV,
// so a job is never sent a translation nobody read. Owns no storage and asks no model itself.

import type { Profile } from "../profile/profile.ts";
import { says, unknownNumbers } from "../tailoring/checks.ts";
import type { Content } from "./shape.ts";

export type German = Content["german"];

/**
 * Every text a CV prints from this base CV that is worded in a language: once each, in the order
 * printed. Names (people, companies, schools, skills, certificates) are left out: they stay as
 * they are. The profile's own entries count too, since the page copies them from there.
 */
export function wordedTexts(content: Content, profile: Profile | null): string[] {
  const texts = [
    content.headline,
    content.summary,
    ...content.experience.flatMap((e) => [e.title, e.location, ...e.bullets.map((b) => b.text)]),
    ...content.projects.flatMap((p) => [p.title, ...p.bullets.map((b) => b.text)]),
    ...content.education.flatMap((e) => [e.degree, e.location, e.grade]),
    ...content.skill_groups.map((g) => g.name),
    ...content.languages.flatMap((l) => [l.name, l.level]),
    ...(profile
      ? [
          profile.about.city,
          ...profile.experience.flatMap((e) => [e.title, e.location]),
          ...profile.projects.filter((p, i) => content.projects.some((x) => x.ref === `projects:${p.id || `#${i}`}`)).map((p) => p.title),
          ...profile.education.flatMap((e) => [e.degree, e.location, e.grade]),
          ...profile.languages.flatMap((l) => [l.name, l.level]),
        ]
      : []),
  ];
  return [...new Set(texts.map((t) => t.trim()).filter((t) => /\p{L}/u.test(t)))];
}

/** The texts that have no German yet; a reworded English line is one of them. */
export function germanMissing(content: Content, profile: Profile | null): string[] {
  const have = new Set(content.german.map((g) => g.text));
  return wordedTexts(content, profile).filter((t) => !have.has(t));
}

/** Says a text of the base CV in German; one without a German version stays as it is. */
export function germanOf(content: Content): (text: string) => string {
  const by = new Map(content.german.map((g) => [g.text, g.german]));
  return (text) => by.get(text.trim()) ?? text;
}

/** The German lines with some set anew; those whose English is no longer in the base CV go. */
export function withGerman(content: Content, profile: Profile | null, set: German): German {
  const by = new Map([...content.german, ...set].map((g) => [g.text, g.german]));
  return wordedTexts(content, profile).flatMap((text) => (by.has(text) ? [{ text, german: by.get(text)! }] : []));
}

/** The prompt for the lines given; `problems` says what was wrong with an earlier answer, by line. */
export function translatePrompt(texts: string[], skills: string[], problems: Map<string, string> = new Map()): string {
  return [
    "You translate lines of a CV into German, for employers in Germany. The person approves your lines once, and they are then sent as they stand.",
    "",
    "- Say exactly what the English line says: nothing added, nothing left out, nothing made stronger. Keep every number and every qualifier such as \"about\" or \"in testing\".",
    "- Write as a good native speaker would, not as a translation: short, active, concrete. Do not follow the English word order, and split a long line into two sentences rather than nest it.",
    "- Start a line about work with its verb, without \"ich\": past tense for what is done (\"Entwickelte\", \"Senkte\", \"Verkürzte\"), present tense for what goes on (\"Leitet\"). Never turn verbs into chains of nouns: \"Senkte die Ladezeit um etwa 20 %, indem ...\", not \"Senkung der Ladezeit durch Beseitigung von ...\".",
    "- A summary is two or three plain sentences that start with the role and go on with verbs.",
    "- Use one word for one thing throughout: \"KI\" for AI, except inside names and job titles.",
    "- Keep the names of technologies, products and companies, and the English terms German developers use (Backend, Deployment, Frontend).",
    "- Job titles: keep one that German postings use in English, such as Software Engineer. Do not guess the person's gender.",
    "- Degrees, grades, places and language levels: as a German CV writes them, with the official name of a degree kept.",
    ...(skills.length ? ["", `Names to keep exactly as written wherever a line has them: ${skills.join(", ")}`] : []),
    ...(problems.size ? ["", "These lines were wrong in your last answer:", ...[...problems].map(([text, why]) => `- ${JSON.stringify(text)}: ${why}`)] : []),
    "",
    'Answer with one JSON object and nothing else, with every line below by its number: {"lines": [{"n": number, "german": string}]}',
    "",
    JSON.stringify(texts.map((text, i) => ({ n: i + 1, text }))),
  ].join("\n");
}

const spaced = (text: string): string => text.replace(/[-‑–]/g, " ");

/** What is wrong with a German line. `false` marks one that must not be kept, as it says something else. */
function wrongIn(text: string, german: string, skills: string[]): { why: string; keep: boolean } | null {
  if (german === "" || german.length > 1200) return { why: "it is empty or too long", keep: false };
  const changed = [...unknownNumbers(german, [text]), ...unknownNumbers(text, [german])];
  if (changed.length) return { why: `its numbers are not those of the English line (${[...new Set(changed.map((c) => c.number))].join(", ")})`, keep: false };
  const lost = skills.filter((s) => says(spaced(text), spaced(s)) && !says(spaced(german), spaced(s)));
  return lost.length ? { why: `it leaves out ${lost.join(", ")}`, keep: true } : null;
}

/**
 * The German of the texts, asked for in one call, and once more for the lines that were wrong.
 * A line whose numbers changed twice is left out; one that only words a skill differently is kept,
 * since the user reads it. `ask` gives the parsed answer.
 */
export async function translate(texts: string[], skills: string[], ask: (prompt: string) => Promise<Record<string, unknown>>): Promise<German> {
  const done = new Map<string, string>();
  let problems = new Map<string, string>();
  for (let attempt = 0, left = texts; attempt < 2 && left.length > 0; attempt++) {
    const answer = await ask(translatePrompt(left, skills, problems));
    const lines = Array.isArray(answer["lines"]) ? (answer["lines"] as { n?: unknown; german?: unknown }[]) : [];
    const by = new Map(lines.map((l) => [Number(l?.n), typeof l?.german === "string" ? l.german.replace(/\s+/g, " ").trim() : ""]));
    problems = new Map();
    left.forEach((text, i) => {
      const german = by.get(i + 1) ?? "";
      const wrong = wrongIn(text, german, skills);
      if (wrong) problems.set(text, wrong.why);
      if (!wrong || wrong.keep) done.set(text, german);
    });
    left = left.filter((text) => problems.has(text));
  }
  return texts.flatMap((text) => (done.has(text) ? [{ text, german: done.get(text)! }] : []));
}
