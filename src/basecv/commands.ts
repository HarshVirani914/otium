// The commands over base CVs: draft them with the writer role, list, read, edit, approve and
// retire. Owns their inputs and who may give them: drafting and reading are anyone's, every
// change to what a base CV says is the user's.

import { z } from "zod";

import { macSystem } from "../cli/system.ts";
import { changing, reading, working, type Command, type Places } from "../core/command.ts";
import { callModel, ModelCallError } from "../core/model-call.ts";
import { usageSink } from "../core/model-usage.ts";
import { environmentOf } from "../settings/environment.ts";
import { Refusal } from "../core/refusal.ts";
import { keptProfile } from "../profile/store.ts";
import { Settings } from "../settings/store.ts";
import { answerOf, buildContent, draftPrompt, type Family } from "./draft.ts";
import { bulletShape, contentShape, entryOf, familyId, type Content } from "./shape.ts";
import { approve, approvedBase, changeBase, findBase, listBases, retire, saveDraft, type Base } from "./store.ts";

const WRITER_TIMEOUT_MS = 300_000;

const family = z.strictObject({ name: z.string().trim().min(1).max(80), titles: z.array(z.string().trim().min(1).max(100)).max(10).default([]) });
const id = z.string().trim().min(1).max(60).describe("The role family's id, such as ai-engineer.");

const baseAnswer = z.strictObject({
  id: z.string(),
  version: z.number().int(),
  family: z.string(),
  titles: z.array(z.string()),
  status: z.enum(["draft", "approved", "retired"]),
  content: contentShape,
  at: z.string().describe("When this version was last written."),
  approved_at: z.string().nullable(),
});
const shown = (b: Base) => ({ id: b.id, version: b.version, family: b.family, titles: b.titles, status: b.status, content: b.content, at: b.at, approved_at: b.approvedAt });

async function ask(places: Pick<Places, "dataDir" | "env">, prompt: string): Promise<string> {
  const settings = Settings.open(places.dataDir);
  try {
    return await callModel("writer", prompt, { settings, env: environmentOf(places as Places, settings), system: macSystem(), timeoutMs: WRITER_TIMEOUT_MS, usage: usageSink(places.dataDir) });
  } finally {
    settings.close();
  }
}

export const BASE_CV_COMMANDS: readonly Command[] = [
  working({
    name: "draft_base_cvs",
    destructive: false,
    idempotent: false,
    openWorld: true,
    title: "Draft base CVs",
    description:
      "Draft one base CV per role family from the profile with the writer role. Employers, titles, schools and dates are copied from the profile; a bullet that names no profile entry is dropped. A family drafted again gets its next draft version; the approved version stays in use. Nothing is used until the user approves it.",
    givenBy: "both",
    input: z.strictObject({ families: z.array(family).min(1).max(6).describe("The role families, each with the titles its base CV may use as a headline.") }),
    output: z.strictObject({ drafts: z.array(z.strictObject({ id: z.string(), family: z.string(), version: z.number().int(), dropped: z.number().int().describe("Bullets and skills the writer proposed that the profile does not back.") })) }),
    start: (change, input) => {
      const kept = keptProfile(change.db);
      if (!kept) throw new Refusal("There is no profile yet. Fill it in on the Profile page, then draft base CVs.");
      for (const f of input.families) if (familyId(f.name) === "") throw new Refusal(`"${f.name}" has no letters or digits to make an id from.`);
      return { profile: kept.profile, families: input.families };
    },
    work: async ({ profile, families }, places) => {
      const answers: { family: Family; answer: Record<string, unknown> }[] = [];
      for (const f of families) {
        try {
          const answer = answerOf(await ask(places, draftPrompt(profile, f)));
          if (!answer) throw new Refusal(`The writer's answer for "${f.name}" held no JSON object, so nothing was drafted.`);
          answers.push({ family: f, answer });
        } catch (error) {
          if (error instanceof ModelCallError) throw new Refusal(`The writer could not draft "${f.name}": ${error.message}`);
          throw error;
        }
      }
      return answers;
    },
    finish: (change, _input, { profile }, answers) => ({
      drafts: answers.map(({ family: f, answer }) => {
        const { content, dropped } = buildContent(profile, answer);
        const id = familyId(f.name);
        return { id, family: f.name, version: saveDraft(change, id, f.name, f.titles, content), dropped };
      }),
    }),
  }),
  reading({
    name: "list_base_cvs",
    title: "Base CVs",
    description: "Every role family with its newest version and status, and the approved version that is in use (null when none is), each with its date.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({ bases: z.array(z.strictObject({ id: z.string(), family: z.string(), titles: z.array(z.string()), latest_version: z.number().int(), latest_status: z.enum(["draft", "approved", "retired"]), approved_version: z.number().int().nullable(), at: z.string(), approved_at: z.string().nullable() })) }),
    handle: (db) => ({ bases: listBases(db) }),
  }),
  reading({
    name: "get_base_cv",
    title: "A base CV",
    description: "One base CV: the newest version, a version named, or with approved true the version in use.",
    givenBy: "both",
    input: z.strictObject({ id, version: z.number().int().min(1).optional(), approved: z.boolean().optional() }),
    output: z.strictObject({ base: baseAnswer }),
    handle: (db, input) => {
      const base = input.approved ? approvedBase(db, input.id) : findBase(db, input.id, input.version);
      if (!base) throw new Refusal(input.approved ? `No version of "${input.id}" is approved.` : `There is no base CV "${input.id}"${input.version ? ` at version ${input.version}` : ""}.`);
      return { base: shown(base) };
    },
  }),
  changing({
    name: "edit_base_cv",
    destructive: false,
    idempotent: false,
    title: "Edit a base CV",
    description:
      "Change the headline, summary, titles or skills of a base CV, reword bullets by id, remove bullets, or add a bullet that names a profile entry. A draft is changed in place; editing an approved version makes a new draft and the approved one stays in use until the draft is approved. Employers, titles and dates belong to the profile.",
    givenBy: "user",
    input: z.strictObject({
      id,
      based_on: z.number().int().min(1).describe("The newest version, as read; refused when it has changed."),
      headline: z.string().trim().max(120).optional(),
      summary: z.string().trim().max(1200).optional(),
      titles: z.array(z.string().trim().min(1).max(100)).max(10).optional(),
      skills: z.array(z.string().trim().min(1).max(100)).max(80).optional(),
      set_bullets: z.array(z.strictObject({ id: bulletShape.shape.id, text: bulletShape.shape.text })).max(60).optional(),
      remove_bullets: z.array(bulletShape.shape.id).max(60).optional(),
      add_bullets: z.array(z.strictObject({ entry: z.string().describe("The profile entry's reference, such as experience:northwind_dev."), text: bulletShape.shape.text })).max(30).optional(),
    }),
    output: z.strictObject({ base: baseAnswer }),
    before: (_places, _now, db) => ({ profile: keptProfile(db)?.profile ?? null }),
    handle: (change, input, { profile }) => ({
      base: shown(
        changeBase(change, input.id, input.based_on, (b) => {
          const content: Content = structuredClone(b.content);
          if (input.headline !== undefined) content.headline = input.headline;
          if (input.summary !== undefined) content.summary = input.summary;
          if (input.skills !== undefined) content.skills = input.skills;
          const all = [...content.experience, ...content.projects].flatMap((e) => e.bullets);
          for (const s of input.set_bullets ?? []) {
            const hit = all.find((x) => x.id === s.id);
            if (!hit) throw new Refusal(`This base CV has no bullet ${s.id}.`);
            hit.text = s.text;
          }
          const gone = new Set(input.remove_bullets ?? []);
          for (const g of gone) if (!all.some((x) => x.id === g)) throw new Refusal(`This base CV has no bullet ${g}.`);
          for (const e of [...content.experience, ...content.projects]) e.bullets = e.bullets.filter((x) => !gone.has(x.id));
          let next = Math.max(0, ...all.map((x) => Number(x.id.slice(1)))) + 1;
          for (const a of input.add_bullets ?? []) {
            if (!profile || !entryOf(profile, a.entry)) throw new Refusal(`The profile has no entry ${a.entry}, so a bullet cannot come from it.`);
            const target = [...content.experience, ...content.projects].find((e) => e.ref === a.entry);
            if (!target) throw new Refusal(`This base CV does not list ${a.entry}. Draft it again to include the entry.`);
            target.bullets.push({ id: `b${next++}`, text: a.text, from: a.entry });
          }
          return { titles: input.titles, content };
        }),
      ),
    }),
  }),
  changing({
    name: "approve_base_cv",
    destructive: false,
    idempotent: true,
    title: "Approve a base CV",
    description: "Approve a draft version so jobs may be tailored from it, refused when it changed after `read_at`. The approved version before it is retired. Only the user approves.",
    givenBy: "user",
    input: z.strictObject({ id, version: z.number().int().min(1), read_at: z.string().optional().describe("The draft's `at` as you read it.") }),
    output: z.strictObject({ base: baseAnswer }),
    handle: (change, input) => ({ base: shown(approve(change, input.id, input.version, input.read_at)) }),
  }),
  changing({
    name: "retire_base_cv",
    destructive: true,
    idempotent: true,
    title: "Retire a base CV",
    description: "Retire the approved version of a role family, so no job is tailored from it until a new version is approved.",
    givenBy: "user",
    input: z.strictObject({ id }),
    output: z.strictObject({ id: z.string() }),
    handle: (change, input) => {
      retire(change, input.id);
      return { id: input.id };
    },
  }),
];
