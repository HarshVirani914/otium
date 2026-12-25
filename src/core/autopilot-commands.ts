// The commands that switch Autopilot, ask for a round now and show how it stands. Owns their
// inputs and refusals; switching and taking jobs are their modules'.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import { keptProfile } from "../profile/store.ts";
import { askWhatIsDue } from "../search/commands.ts";
import { configuredSources } from "../search/sources.ts";
import { applyingSearches, lackingFor, nextInLine } from "./autopilot.ts";
import { allSentLately, autopilotOf, isWorking, since, takenJobs, usedToday, waitsFor } from "./autopilot-state.ts";
import { startRound, switchAutopilot } from "./autopilot-switch.ts";
import { boardsOf } from "./boards.ts";
import { changing, reading, type Command } from "./command.ts";
import { ledgerJob } from "./ledger.ts";
import { heldNow } from "./tasks.ts";
import { heldReads } from "./portal-reads.ts";
import { Refusal } from "./refusal.ts";
import { STATES } from "./stages.ts";

/** How many of its latest jobs are listed; the ledger has them all. */
const LISTED = 50;
/** How many of the jobs next in line are shown. */
const IN_LINE = 10;
const reason = z.string().trim().min(1).max(500).optional().describe("Why, kept in the event log.");

const switchShape = z.strictObject({ on: z.boolean(), practice: z.boolean() });

export const autopilotShape = switchShape.extend({
  /** Whether the user has said yes or no to switching it on. */
  answered: z.boolean(),
  /** Whether a round asked for with search_and_apply_now is under way. */
  now: z.boolean(),
  /** Which of the things Otium does are switched on; Autopilot needs all of them. */
  parts: z.strictObject({ search: z.boolean(), tailor: z.boolean(), apply: z.boolean() }),
  /** Why no application moves just now; null while it works or is off. */
  waits: z.string().nullable(),
  /** The daily number, how much of it is used, and how many of those used were sent; the others are unfinished. */
  daily: z.strictObject({ limit: z.number(), used: z.number(), sent: z.number() }),
  /** When each application of the last 24 hours was sent, those asked for by hand too, the oldest first. */
  sent: z.array(z.string()),
  shares: z.array(z.strictObject({ search: z.string(), name: z.string(), share: z.number().nullable(), used: z.number() })),
  /** The agents at work now, and on what: a job, or a portal. */
  agents: z.array(z.strictObject({ agent: z.string(), doing: z.string(), job: z.string().nullable(), about: z.string() })),
  /** When an agent last asked for anything, since the service started. */
  lastAgentCall: z.string().nullable(),
  jobs: z.array(z.strictObject({ id: z.string(), company: z.string(), title: z.string(), search: z.string().nullable(), state: z.enum(STATES), score: z.number().nullable(), takenAt: z.string(), rehearsed: z.boolean() })),
});

/** Who is working and on what: the tasks and portal reads agents hold. */
function atWorkNow(db: DatabaseSync): z.infer<typeof autopilotShape>["agents"] {
  return [
    ...heldNow(db).map(({ holder, kind, jobId }) => ({ agent: holder, doing: kind, job: jobId, about: ledgerJob(db, jobId).company })),
    ...heldReads(db).map(({ holder, site }) => ({ agent: holder, doing: "read_portal", job: null, about: site })),
  ];
}

export const AUTOPILOT_COMMANDS: readonly Command[] = [
  reading({
    name: "get_autopilot",
    title: "Autopilot",
    description:
      "Whether Autopilot applies to new jobs by itself, in practice or for real, why it waits when it does, how much of the daily number and of each saved search's share is used, when each application of the last 24 hours was sent, its latest jobs, and what agents are doing now. A place is used by an application sent in the last 24 hours or under way.",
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
        parts: pacing.parts,
        waits: isWorking(db) ? waitsFor(db, pacing, at) : null,
        daily: { limit: pacing.autopilot.daily, used: used.all, sent: used.sent },
        sent: allSentLately(db, at),
        shares: applyingSearches(keptProfile(db)?.profile).map((s) => ({ search: s.id, name: s.name, share: s.dailyShare, used: used.bySearch.get(s.id) ?? 0 })),
        agents: atWorkNow(db),
        lastAgentCall: places.agent?.activity.lastCall?.toISOString() ?? null,
        // A job an earlier run ended is history: it was never Autopilot's.
        jobs: takenJobs(db)
          .filter((t) => t.found !== null || !["applied", "skipped", "closed"].includes(t.state) || (t.sentAt ?? "") > since(at))
          .slice(0, LISTED)
          .map(({ job, search, state, score, takenAt, rehearsed }) => {
            const { company, role } = ledgerJob(db, job);
            return { id: job, company, title: role, search, state, score, takenAt, rehearsed };
          }),
      };
    },
  }),
  reading({
    name: "next_in_line",
    title: "Next in line",
    description:
      "The jobs Autopilot would apply to next, in its order, whether it is on or off, each with its score and the saved search it is taken for; and the score of every waiting job, those below the lowest match too. Hide a job to skip it.",
    givenBy: "both",
    input: z.strictObject({}),
    output: z.strictObject({
      jobs: z.array(z.strictObject({ id: z.string(), company: z.string(), title: z.string(), place: z.string(), score: z.number(), search: z.string() })),
      scores: z.array(z.number()),
    }),
    handle: (db, _input, places, now) => {
      const { jobs, scores } = nextInLine(db, places, now, IN_LINE);
      return { jobs: jobs.map(({ number, search, score, posting }) => ({ id: `found-${number}`, company: posting.company, title: posting.title, place: posting.location, score, search })), scores };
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
      "Read the sources that are due, then apply to the good jobs of the list, on any day and whether Autopilot is on or off, until none is left or the daily number is reached. Real applications are sent without asking, unless practice is on. Refused when something needed is missing.",
    givenBy: "user",
    input: z.strictObject({ reason }),
    output: z.strictObject({ now: z.boolean(), reading: z.array(z.string()) }),
    before: async (places, now, db) => ({ configured: configuredSources(db, places, now), lacks: await lackingFor(db, places)(now) }),
    handle: (change, _input, { configured, lacks }) => {
      if (lacks !== null) throw new Refusal(lacks);
      startRound(change);
      return { now: true, reading: askWhatIsDue(change.db, configured, change.at) };
    },
  }),
];
