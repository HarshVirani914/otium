// The commands that switch Autopilot, ask for a round now and show how it stands. Owns their
// inputs and refusals; switching and taking jobs are their modules'.

import { z } from "zod";

import { keptProfile } from "../profile/store.ts";
import { askWhatIsDue } from "../search/commands.ts";
import { configuredSources } from "../search/sources.ts";
import { applyingSearches, lackingFor } from "./autopilot.ts";
import { autopilotOf, isWorking, takenJobs, usedToday, waitsFor } from "./autopilot-state.ts";
import { startRound, switchAutopilot } from "./autopilot-switch.ts";
import { boardsOf } from "./boards.ts";
import { changing, reading, type Command } from "./command.ts";
import { ledgerJob } from "./ledger.ts";
import { Refusal } from "./refusal.ts";
import { latestRun } from "./runs.ts";
import { STATES } from "./stages.ts";

/** How many of its latest jobs are listed; the ledger has them all. */
const LISTED = 50;
const reason = z.string().trim().min(1).max(500).optional().describe("Why, kept in the event log.");

const switchShape = z.strictObject({ on: z.boolean(), practice: z.boolean() });

export const autopilotShape = switchShape.extend({
  /** Whether the user has said yes or no to switching it on. */
  answered: z.boolean(),
  /** Whether a round asked for with search_and_apply_now is under way. */
  now: z.boolean(),
  /** Why no application moves just now; null while it works or is off. */
  waits: z.string().nullable(),
  daily: z.strictObject({ limit: z.number(), used: z.number() }),
  shares: z.array(z.strictObject({ search: z.string(), name: z.string(), share: z.number().nullable(), used: z.number() })),
  jobs: z.array(z.strictObject({ id: z.string(), company: z.string(), title: z.string(), search: z.string(), state: z.enum(STATES), score: z.number(), takenAt: z.string(), rehearsed: z.boolean() })),
});

export const AUTOPILOT_COMMANDS: readonly Command[] = [
  reading({
    name: "get_autopilot",
    title: "Autopilot",
    description:
      "Whether Autopilot applies to new jobs by itself, in practice or for real, why it waits when it does, how much of the daily number and of each saved search's share is used, and its latest jobs. A place is used by an application sent in the last 24 hours or under way.",
    givenBy: "both",
    input: z.strictObject({}),
    output: autopilotShape,
    handle: (db, _input, places, now) => {
      const at = now.toISOString();
      const { on, practice, answeredAt, nowSince } = autopilotOf(db);
      const { pacing } = boardsOf(places);
      const used = usedToday(db, at);
      return {
        on,
        practice,
        answered: answeredAt !== null,
        now: nowSince !== null,
        waits: isWorking(db) ? waitsFor(db, pacing, at) : null,
        daily: { limit: pacing.autopilot.daily, used: used.all },
        shares: applyingSearches(keptProfile(db)?.profile).map((s) => ({ search: s.id, name: s.name, share: s.dailyShare, used: used.bySearch.get(s.id) ?? 0 })),
        jobs: takenJobs(db)
          .slice(0, LISTED)
          .map(({ job, search, state, score, takenAt, rehearsed }) => {
            const { company, role } = ledgerJob(db, job);
            return { id: job, company, title: role, search, state, score, takenAt, rehearsed };
          }),
      };
    },
  }),
  changing({
    name: "set_autopilot",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Switch Autopilot",
    description:
      "Switch Autopilot on or off. While it is on, Otium writes a CV and letter for each good new job of the searches set to show and apply and sends the application without asking, within the daily number. With practice true it does everything up to Submit and sends nothing. Switched off, nothing new starts; an application whose Submit was already clicked is finished.",
    givenBy: "user",
    input: z.strictObject({ on: z.boolean().optional(), practice: z.boolean().optional(), reason }),
    output: switchShape,
    handle: (change, { on, practice }) => {
      if (on === undefined && practice === undefined) throw new Refusal("Say what to switch: on or practice.");
      switchAutopilot(change, { on, practice });
      const now = autopilotOf(change.db);
      return { on: now.on, practice: now.practice };
    },
  }),
  changing({
    name: "search_and_apply_now",
    destructive: false,
    idempotent: true,
    openWorld: true,
    title: "Search and apply now",
    description:
      "Read the sources that are due, then apply to the good jobs of the list, on any day and whether Autopilot is on or off, until none is left or the daily number is reached. Real applications are sent without asking, unless practice is on. Refused while a run is open or when something needed is missing.",
    givenBy: "user",
    input: z.strictObject({ reason }),
    output: z.strictObject({ now: z.boolean(), reading: z.array(z.string()) }),
    before: async (places, now, db) => ({ configured: configuredSources(db, places, now), lacks: await lackingFor(db, places)(now) }),
    handle: (change, _input, { configured, lacks }) => {
      const run = latestRun(change.db);
      if (run?.status === "running") throw new Refusal(`${run.id} is open. Stop or close it first.`);
      if (lacks !== null) throw new Refusal(lacks);
      startRound(change);
      return { now: true, reading: askWhatIsDue(change.db, configured, change.at) };
    },
  }),
];
