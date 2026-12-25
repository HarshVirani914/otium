// The values the hard filters need of the user's availability, and the earliest start they give.
// profile/facts.ts builds them from the profile; a value the profile leaves unanswered stops
// discovery with a LogisticsError, the same way the fit gate stops.

export const REMOTE_PREFERENCES = ["any", "remote", "hybrid", "onsite"] as const;
export type RemotePreference = (typeof REMOTE_PREFERENCES)[number];

export interface Logistics {
  /** Places reachable for daily on-site work without moving. */
  onsiteWithoutRelocation: string[];
  /** Places reachable for occasional office days (hybrid work). */
  reachableForOccasionalOfficeDays: string[];
  relocationWilling: boolean;
  remotePreference: RemotePreference;
  noticeDays: number;
  /** Day of the month from which the earliest start moves to the 1st of the next month. */
  monthEndCutoffDay: number;
  /** Last day an enrolled user can work as a student; null for someone who is not enrolled. */
  studentUntil: Date | null;
}

export class LogisticsError extends Error {}

/**
 * The earliest start the user can give on `date`: `noticeDays` later, or the 1st of
 * the next month when the date is on or after the month-end cutoff day.
 */
export function earliestStart(l: Pick<Logistics, "noticeDays" | "monthEndCutoffDay">, date: Date): Date {
  const day = startOfDay(date);
  if (day.getUTCDate() >= l.monthEndCutoffDay) {
    return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1));
  }
  return new Date(day.getTime() + l.noticeDays * 86_400_000);
}

/** Midnight UTC of the given date. */
export function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
