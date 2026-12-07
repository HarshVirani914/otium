// What a tracker row is: its statuses, channels and shape, and the one place a loose record
// (a SQLite row, a legacy tracker.yml row, a partial update) becomes a TrackerEntry.

import { CHANNELS, CLOSED_STATUSES, isChannel, isStatus, keyOf, TRACKER_STATUSES, type Channel, type TrackerStatus } from "../core/statuses.ts";

export { CHANNELS, CLOSED_STATUSES, isChannel, isStatus, keyOf, TRACKER_STATUSES, type Channel, type TrackerStatus };

export interface TrackerEntry {
  company: string;
  role: string;
  /** Relative to the data directory, for example applications/Acme_AIIntern. */
  folder: string;
  source_url: string;
  status: TrackerStatus;
  verdict: string;
  date_added: string;
  date_status_changed: string;
  archived: boolean;
  channel: Channel;
  notes: string;
}

/** The fields an upsert may set; company and role identify the row. */
export type EntryUpdate = Pick<TrackerEntry, "company" | "role"> & Partial<Omit<TrackerEntry, "company" | "role">>;

export const today = (): string => new Date().toISOString().slice(0, 10);
const str = (v: unknown): string => (v === undefined || v === null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

export function normalize(e: Record<string, unknown>): TrackerEntry {
  const status = e["status"] ?? "Evaluated";
  const channel = e["channel"] || "manual";
  return {
    company: str(e["company"]),
    role: str(e["role"]),
    folder: str(e["folder"]),
    source_url: str(e["source_url"]),
    status: isStatus(status) ? status : "Evaluated",
    verdict: str(e["verdict"]),
    date_added: str(e["date_added"]),
    date_status_changed: str(e["date_status_changed"]),
    archived: Boolean(e["archived"]),
    channel: isChannel(channel) ? channel : "manual",
    notes: str(e["notes"]),
  };
}
