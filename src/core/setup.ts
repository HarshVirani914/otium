// The guided setup: which steps the chosen parts need, what each still lacks and where the user
// stopped. Owns that place and the steps left for later; what is missing is asked of the modules,
// and what a step changes is saved by the commands of the page it stands for.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { keptProfile } from "../profile/store.ts";
import type { Part } from "../settings/parts.ts";
import { changing, reading, type Command } from "./command.ts";
import { appendEvent } from "./events.ts";
import { lackShape, moduleStates, partsOn } from "./modules.ts";
import type { PreflightPlaces } from "./preflight/preflight.ts";
import { SETUP_STEPS, STEPS_OF, type Lack, type SetupStep } from "./setup-steps.ts";

const PLACES = ["choose", ...SETUP_STEPS, "ready"] as const;
type Place = (typeof PLACES)[number];

const setupShape = z.strictObject({
  needed: z.boolean().describe("Whether the dashboard opens with the setup: a first start that is not finished."),
  at: z.enum(PLACES).describe("Where the user stopped."),
  later: z.array(z.enum(SETUP_STEPS)).describe("Steps the user left for later."),
  steps: z.array(z.strictObject({ step: z.enum(SETUP_STEPS), lacks: z.array(lackShape) })).describe("The steps the chosen parts need, in order."),
  other: z.array(lackShape).describe("What else the chosen parts lack, which no step covers."),
});

interface Kept {
  at: Place;
  later: SetupStep[];
  /** Whether it was begun before there was a profile; someone who had one is never sent back into it. */
  first: boolean;
  finished: boolean;
}

function kept(db: DatabaseSync): Kept | null {
  const row = db.prepare("SELECT at, later, first, finished_at FROM core_setup").get() as { at: Place; later: string; first: number; finished_at: string | null } | undefined;
  return row ? { at: row.at, later: JSON.parse(row.later) as SetupStep[], first: row.first === 1, finished: row.finished_at !== null } : null;
}

/** The setup as it stands, for the parts that are on now. */
export function setupState(db: DatabaseSync, places: PreflightPlaces): z.infer<typeof setupShape> {
  const on = new Set<Part>(partsOn(places.dataDir));
  const names = SETUP_STEPS.filter((step) => [...on].some((part) => STEPS_OF[part].includes(step)));
  const lacks = new Map<string, Lack>();
  for (const m of moduleStates(db, places)) if (on.has(m.module)) for (const l of m.lacks) lacks.set(JSON.stringify(l), l);
  const all = [...lacks.values()];
  const row = kept(db);
  const at = row && !row.finished && (row.at === "ready" || names.some((n) => n === row.at)) ? row.at : "choose";
  return {
    needed: row ? row.first && !row.finished : keptProfile(db) === null,
    at,
    later: row?.later ?? [],
    steps: names.map((step) => ({ step, lacks: all.filter((l) => l.step === step) })),
    other: all.filter((l) => l.step === null || !names.includes(l.step)),
  };
}

export const SETUP_COMMANDS: readonly Command[] = [
  reading({
    name: "get_setup",
    title: "Guided setup",
    description: "The steps of the guided setup that the parts you use need, what each still lacks, and where you stopped.",
    givenBy: "user",
    input: z.strictObject({}),
    output: setupShape,
    handle: (db, _input, places) => setupState(db, places),
  }),
  changing({
    name: "set_setup",
    destructive: false,
    idempotent: true,
    title: "Keep your place in the setup",
    description: "Keep the step you are at and those you left for later, or finish the setup. It changes nothing else.",
    givenBy: "user",
    input: z.strictObject({
      at: z.enum(PLACES).optional(),
      later: z.array(z.enum(SETUP_STEPS)).max(SETUP_STEPS.length).optional(),
      finished: z.boolean().optional().describe("True ends it; false opens it again."),
    }),
    output: z.strictObject({ at: z.enum(PLACES), later: z.array(z.enum(SETUP_STEPS)), finished: z.boolean() }),
    handle: (change, input) => {
      const was = kept(change.db);
      const now: Kept = {
        at: input.at ?? was?.at ?? "choose",
        later: input.later ? SETUP_STEPS.filter((s) => input.later!.includes(s)) : (was?.later ?? []),
        first: was?.first ?? keptProfile(change.db) === null,
        finished: input.finished ?? was?.finished ?? false,
      };
      change.db
        .prepare(
          `INSERT INTO core_setup (one, at, later, first, finished_at) VALUES (1, ?, ?, ?, ?)
           ON CONFLICT (one) DO UPDATE SET at = excluded.at, later = excluded.later, finished_at = excluded.finished_at`,
        )
        .run(now.at, JSON.stringify(now.later), now.first ? 1 : 0, now.finished ? change.at : null);
      // Each step passed is no news; that it is done, or begun again, is.
      if (now.finished !== (was?.finished ?? false)) {
        appendEvent(change.db, { subject: { kind: "system", id: "setup" }, kind: "setup_changed", who: change.who, reason: change.reason, change: { from: null, to: now.finished ? "finished" : "open" }, at: change.at });
      }
      return { at: now.at, later: now.later, finished: now.finished };
    },
  }),
];
