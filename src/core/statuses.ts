// What an application can be: its statuses, how it was made and what makes two rows one role.
// Owns these words only; the ledger keeps them.

/**
 * Every status, in order. NeedsYou and Submitted are set by the autopilot: NeedsYou = paused
 * on a blocker (CAPTCHA, login, unknown question); Submitted = sent by Otium.
 */
export const TRACKER_STATUSES = [
  "Evaluated", "Skipped", "Drafting", "NeedsYou", "Submitted", "Applied", "Replied", "Interviewing", "Offer", "Rejected", "Ghosted", "Withdrawn",
] as const;
export type TrackerStatus = (typeof TRACKER_STATUSES)[number];
/** The statuses of a role the user has applied to. */
export const APPLIED_STATUSES: readonly TrackerStatus[] = ["Submitted", "Applied", "Replied", "Interviewing", "Offer", "Rejected", "Ghosted", "Withdrawn"];
export const CLOSED_STATUSES: readonly TrackerStatus[] = ["Skipped", "Rejected", "Ghosted", "Withdrawn"];

/** How an application was made. */
export const CHANNELS = ["manual", "autopilot"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Whether a value is one of the statuses. */
export const isStatus = (s: unknown): s is TrackerStatus => (TRACKER_STATUSES as readonly unknown[]).includes(s);
/** Whether a value is one of the channels. */
export const isChannel = (c: unknown): c is Channel => (CHANNELS as readonly unknown[]).includes(c);

/** A role's identity by name: company and role, case-insensitive. */
export const keyOf = (company: string, role: string): string => `${company.toLowerCase().trim()}::${role.toLowerCase().trim()}`;
