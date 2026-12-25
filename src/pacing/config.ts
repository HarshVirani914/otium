// Reads pipeline.yml: silent mode (notifications), the per-site caps (counted over the last 24 hours) and
// the pacing. A missing file or key takes the default value; an invalid file stops the tool with an
// error naming the problem. A run_window, approval or max_rounds key from an older file is ignored.

import { existsSync } from "node:fs";

import { z } from "zod";
import { PARTS, type Part } from "../settings/parts.ts";
import { readDocument, type SettingsReader } from "../settings/source.ts";
import { errorMessage } from "../util/error.ts";

/** The job boards the logged-in browser works on, each under its own caps for any 24 hours. */
export const SITES = ["linkedin", "xing", "stepstone", "indeed"] as const;
export type Site = (typeof SITES)[number];

/**
 * What an agent does on a site: open a search results page (search), open a job page (view),
 * or submit an application there (apply). Search pages have a budget of their own so they
 * cannot use up the job-page views (LinkedIn's 40).
 */
export const SITE_ACTIONS = ["view", "search", "apply"] as const;
export type SiteAction = (typeof SITE_ACTIONS)[number];

/**
 * What a site showed that stops it for the next 24 hours. login: a login wall, the
 * logged-in session is gone (logging in is never automated).
 */
export const WARNING_KINDS = ["warning", "checkpoint", "verification", "login"] as const;
export type WarningKind = (typeof WARNING_KINDS)[number];

/** Caps per action over the last 24 hours; null means no cap. */
export interface SiteCaps {
  view: number | null;
  search: number | null;
  apply: number | null;
}

export interface PipelineConfig {
  /** The time zone clock times in the settings (a schedule, quiet hours) are read in. */
  timezone: string;
  /** Silent mode: while on, nothing notifies the user; what happened is held and told once when it ends. */
  notifications: {
    /** Silent until the user turns it off. */
    silent: boolean;
    /** Silent between two clock times every day (in `timezone`), a window that may wrap past midnight. */
    quietHours: { enabled: boolean; /** Minutes after local midnight. */ start: number; end: number };
  };
  caps: Record<Site, SiteCaps>;
  /** The gap after an action on a site before the next one is drawn between these. */
  minGapSeconds: number;
  maxGapSeconds: number;
  /**
   * The Mailflare addresses ATS accounts are created with:
   * address for every site ("" until the user sets one: no accounts are made), reserve
   * (null until the user creates it) for a site that blocks the first. CVs, letters and
   * application forms keep the profile's own address.
   */
  accounts: { address: string; reserve: string | null };
  /** Days without a reply after which an application asks for a follow-up. */
  followUpDays: number;
  /** A job whose Submit was clicked but nothing proves: how often its confirmation mail is looked for, and for how long before it goes to the user. */
  unconfirmed: { recheckMinutes: number; windowHours: number };
  /** Which of the things Otium does are switched on. */
  parts: Record<Part, boolean>;
  /** How much Autopilot applies to by itself, and when. */
  autopilot: {
    /** Applications sent in any 24 hours; what the user asked for by hand never counts. */
    daily: number;
    /** Jobs worked on side by side. */
    atATime: number;
    /** The lowest score, 0 to 1, a job is applied to with. */
    minScore: number;
    /** The days of the week, in `timezone`, applications go out on. */
    days: Weekday[];
    /** The hour from which a search's unused share goes to the others. */
    eveningHour: number;
  };
}

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** The default values: Germany's time zone, LinkedIn 40 job-page views, 16 search pages and 5 Easy Apply applications, XING 5, StepStone and Indeed 10 each. */
export const DEFAULT_PIPELINE_CONFIG: PipelineConfig = {
  timezone: "Europe/Berlin",
  notifications: { silent: false, quietHours: { enabled: false, start: 23 * 60, end: 8 * 60 } },
  caps: {
    linkedin: { view: 40, search: 16, apply: 5 },
    xing: { view: null, search: null, apply: 5 },
    stepstone: { view: null, search: null, apply: 10 },
    indeed: { view: null, search: null, apply: 10 },
  },
  minGapSeconds: 20,
  maxGapSeconds: 60,
  accounts: { address: "", reserve: null },
  followUpDays: 14,
  unconfirmed: { recheckMinutes: 30, windowHours: 24 },
  parts: { search: true, tailor: true, apply: true },
  autopilot: { daily: 15, atATime: 3, minScore: 0.6, days: ["mon", "tue", "wed", "thu", "fri"], eveningHour: 18 },
};

export class PipelineConfigError extends Error {}

const cap = z.number().int().min(0).nullable();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be "HH:MM"');

const schema = z.object({
  timezone: z
    .string()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "is not a known time zone")
    .optional(),
  notifications: z
    .object({
      silent: z.boolean().optional(),
      quiet_hours: z.object({ enabled: z.boolean().optional(), start: clock.optional(), end: clock.optional() }).optional(),
    })
    .optional(),
  caps: z
    .object(Object.fromEntries(SITES.map((s) => [s, z.object({ views: cap.optional(), searches: cap.optional(), applications: cap.optional() }).optional()])))
    .optional(),
  pacing: z
    .object({ min_gap_seconds: z.number().min(0).optional(), max_gap_seconds: z.number().min(0).optional() })
    .optional(),
  accounts: z.object({ address: z.union([z.literal(""), z.email()]).optional(), reserve: z.email().nullable().optional() }).optional(),
  tracker: z.object({ follow_up_days: z.number().int().min(1).max(365).optional() }).optional(),
  unconfirmed: z.object({ recheck_minutes: z.number().int().min(5).max(30).optional(), window_hours: z.number().int().min(1).max(336).optional() }).optional(),
  parts: z.object(Object.fromEntries(PARTS.map((part) => [part, z.boolean().optional()]))).optional(),
  autopilot: z
    .object({
      daily: z.number().int().min(1).max(100).optional(),
      at_a_time: z.number().int().min(1).max(10).optional(),
      min_score: z.number().min(0).max(1).optional(),
      days: z.array(z.enum(WEEKDAYS)).optional(),
      evening_hour: z.number().int().min(0).max(23).optional(),
    })
    .optional(),
});

/** Reads the pipeline settings, or the pipeline.yml at a path (a file that does not exist gives the defaults). */
export function loadPipelineConfig(source: SettingsReader): PipelineConfig {
  if (typeof source === "string" && !existsSync(source)) return DEFAULT_PIPELINE_CONFIG;
  let read: { doc: unknown; where: string };
  try {
    read = readDocument(source, "pipeline", "pipeline config");
  } catch (error) {
    throw new PipelineConfigError(`Cannot read the pipeline config ${String(source)}: ${errorMessage(error)}`);
  }
  return parsePipeline(read.doc, read.where);
}

/** Validates a pipeline document as loadPipelineConfig does; throws PipelineConfigError naming `where` and every problem. */
export function parsePipeline(doc: unknown, where: string): PipelineConfig {
  const parsed = schema.safeParse(doc ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new PipelineConfigError(`The ${where} is invalid: ${issues}`);
  }
  const raw = parsed.data;
  const d = DEFAULT_PIPELINE_CONFIG;
  const quiet = raw.notifications?.quiet_hours;
  const quietHours = {
    enabled: quiet?.enabled ?? d.notifications.quietHours.enabled,
    start: quiet?.start === undefined ? d.notifications.quietHours.start : minutes(quiet.start),
    end: quiet?.end === undefined ? d.notifications.quietHours.end : minutes(quiet.end),
  };
  if (quietHours.start === quietHours.end) {
    throw new PipelineConfigError(`The ${where} is invalid: notifications.quiet_hours: start and end must differ`);
  }
  const caps = Object.fromEntries(
    SITES.map((site) => {
      const given = raw.caps?.[site];
      return [
        site,
        {
          view: given?.views === undefined ? d.caps[site].view : given.views,
          search: given?.searches === undefined ? d.caps[site].search : given.searches,
          apply: given?.applications === undefined ? d.caps[site].apply : given.applications,
        },
      ];
    }),
  ) as Record<Site, SiteCaps>;
  const minGapSeconds = raw.pacing?.min_gap_seconds ?? d.minGapSeconds;
  const maxGapSeconds = raw.pacing?.max_gap_seconds ?? d.maxGapSeconds;
  if (maxGapSeconds < minGapSeconds) {
    throw new PipelineConfigError(
      `The ${where} is invalid: pacing: max_gap_seconds (${maxGapSeconds}) is less than min_gap_seconds (${minGapSeconds})`,
    );
  }
  const accounts = {
    address: raw.accounts?.address ?? d.accounts.address,
    reserve: raw.accounts?.reserve === undefined ? d.accounts.reserve : raw.accounts.reserve,
  };
  if (accounts.reserve !== null && accounts.reserve.toLowerCase() === accounts.address.toLowerCase()) {
    throw new PipelineConfigError(`The ${where} is invalid: accounts: reserve must differ from address`);
  }
  return {
    timezone: raw.timezone ?? d.timezone,
    notifications: { silent: raw.notifications?.silent ?? d.notifications.silent, quietHours },
    caps,
    minGapSeconds,
    maxGapSeconds,
    accounts,
    followUpDays: raw.tracker?.follow_up_days ?? d.followUpDays,
    unconfirmed: { recheckMinutes: raw.unconfirmed?.recheck_minutes ?? d.unconfirmed.recheckMinutes, windowHours: raw.unconfirmed?.window_hours ?? d.unconfirmed.windowHours },
    parts: Object.fromEntries(PARTS.map((part) => [part, raw.parts?.[part] ?? d.parts[part]])) as Record<Part, boolean>,
    autopilot: {
      daily: raw.autopilot?.daily ?? d.autopilot.daily,
      atATime: raw.autopilot?.at_a_time ?? d.autopilot.atATime,
      minScore: raw.autopilot?.min_score ?? d.autopilot.minScore,
      days: raw.autopilot?.days ?? d.autopilot.days,
      eveningHour: raw.autopilot?.evening_hour ?? d.autopilot.eveningHour,
    },
  };
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Minutes after midnight as HH:MM. */
export function formatMinutes(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
