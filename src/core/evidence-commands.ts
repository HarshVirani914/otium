// The commands over the evidence store: list stories, read one, save one as a new version,
// see which skills a fact backs and where the evidence is weak, list the voice samples, export
// and import. Owns their inputs and who may give them:
// reading is anyone's, every change is the user's.

import { z } from "zod";

import { voiceSamples } from "../tailoring/voice.ts";
import { errorMessage } from "../util/error.ts";
import { changing, reading, type Command } from "./command.ts";
import { storyWarningShape, storyWarnings } from "./evidence-warnings.ts";
import { Refusal } from "./refusal.ts";
import { exportStories, importStories, listStories, saveStory, skillShape, skillsWithEvidence, storyDetailShape, storyLineShape, storyOf, storyShape } from "./evidence.ts";

const voiceList = z.array(z.strictObject({ text: z.string(), ids: z.array(z.string()), kinds: z.array(z.string()) }));

const folder = z.string().trim().min(1).max(1000).optional().describe("An absolute path; without one, the user data directory.");

export const EVIDENCE_COMMANDS: readonly Command[] = [
  reading({
    name: "list_stories",
    title: "Stories",
    description: "Every story the user keeps as evidence, at its newest version.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ stories: z.array(storyLineShape) }),
    handle: (db) => ({ stories: listStories(db) }),
  }),
  reading({
    name: "get_story",
    title: "One story",
    description: "One version of a story: its facts with their ids and qualifiers, its facets, what must never be claimed about it, and every version. Only the user changes a story.",
    givenBy: "both",
    input: z.strictObject({ id: z.string().trim().min(1).max(100).describe("The story, as list_stories names it."), version: z.number().int().positive().optional() }),
    output: storyDetailShape,
    handle: (db, input) => storyOf(db, input.id, input.version),
  }),
  reading({
    name: "list_skills",
    title: "Skills and their evidence",
    description: "Every skill of the profile and its evidence strength: backed, with the facts that name it, or listed_only when none does.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ skills: z.array(skillShape) }),
    handle: (db) => ({ skills: skillsWithEvidence(db) }),
  }),
  reading({
    name: "list_story_warnings",
    title: "Weak evidence",
    description: "Where the evidence is weak: a number with no source, a skill of the profile that no fact backs, two facts of a story that say nearly the same, and a story with no facets.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ warnings: z.array(storyWarningShape) }),
    handle: (db) => ({ warnings: storyWarnings(db) }),
  }),
  reading({
    name: "list_voice_samples",
    title: "Voice samples",
    description: "The approved library sentences by language, as examples of the user's tone and level of detail, never material for a document. A sentence kept under several ids is listed once.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ en: voiceList, de: voiceList }),
    handle: (_db, _input, { dataDir }) => {
      try {
        return voiceSamples(dataDir);
      } catch (error) {
        throw new Refusal(`The library cannot be read: ${errorMessage(error)}`);
      }
    },
  }),
  changing({
    name: "save_story",
    destructive: false,
    idempotent: true,
    title: "Save a story",
    description: "Approve a story, whole, as its next version. A fact that stays keeps its id.",
    givenBy: "user",
    input: z.strictObject({ story: storyShape, based_on: z.number().int().min(0).describe("The version the story was edited from; 0 for a new one."), note: z.string().trim().max(200).optional() }),
    output: storyDetailShape,
    handle: (change, input) => {
      saveStory(change, input.story, input.based_on, input.note ?? "");
      return storyOf(change.db, input.story.id);
    },
  }),
  changing({
    name: "import_stories",
    destructive: false,
    idempotent: true,
    title: "Import stories",
    description: "Seed an empty database with every story file under a folder's evidence/, as approved versions. Refused once any story is kept; no file is changed.",
    givenBy: "user",
    input: z.strictObject({ folder }),
    output: z.strictObject({ added: z.array(z.string()) }),
    before: ({ dataDir }) => dataDir,
    handle: (change, input, dataDir) => importStories(change, dataDir, input.folder),
  }),
  changing({
    name: "export_stories",
    destructive: false,
    idempotent: true,
    title: "Export stories",
    description: "Write the newest version of every story into a folder's evidence/, one file each. A file that is replaced is kept beside it.",
    givenBy: "user",
    input: z.strictObject({ folder }),
    output: z.strictObject({ folder: z.string(), written: z.array(z.string()), backups: z.array(z.string()) }),
    before: ({ dataDir }) => dataDir,
    handle: (change, input, dataDir) => exportStories(change, dataDir, input.folder),
  }),
];
