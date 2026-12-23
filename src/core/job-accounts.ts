// Which job used which portal account: the three events an account step leaves on a job
// (account_made, account_signed_in, account_rejected), the read of them, and the command the
// dashboard shows them with. Owns that record only; the passwords are the vault's and never
// come near an event, and the account rules are accounts/site.ts's.

import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

import type { Outcome } from "../accounts/site.ts";
import { reading, type Command } from "./command.ts";
import { appendEvent } from "./events.ts";
import { ledgerJob } from "./ledger.ts";
import type { Change } from "./change.ts";

const KINDS = { "signed-up": "account_made", "signed-in": "account_signed_in", rejected: "account_rejected" } as const satisfies Record<Outcome, string>;
type Kind = (typeof KINDS)[Outcome];
const KIND_LIST: readonly string[] = Object.values(KINDS);

const CONFIRMED = "site confirmed it: yes";
const UNCONFIRMED = "site confirmed it: no";

// An event has a from and a to and nothing else to hold data, so the login email is the from and the
// site the to; the dashboard and get_account read the steps back with accountUses.

/**
 * Notes on the job what the site said to an account step. The event names the site and the login
 * email (change from and to) and whether the site has taken the account; it has no password to name.
 */
export function recordAccountStep(change: Change, jobId: string, outcome: Outcome, account: { site: string; email: string; confirmed: boolean }): void {
  appendEvent(change.db, {
    subject: { kind: "job", id: jobId },
    kind: KINDS[outcome],
    who: change.who,
    reason: account.confirmed ? CONFIRMED : UNCONFIRMED,
    change: { from: account.email, to: account.site },
    at: change.at,
  });
}

export const accountUseShape = z.strictObject({
  site: z.string(),
  email: z.string(),
  job: z.strictObject({ id: z.string(), company: z.string(), role: z.string() }),
  kind: z.enum(["account_made", "account_signed_in", "account_rejected"]),
  /** Whether the site had taken the account when this step ended. */
  confirmed: z.boolean(),
  at: z.string(),
  /** When the newest account on this site was made, or null when no job's event says. */
  made: z.string().nullable(),
});
export type AccountUse = z.infer<typeof accountUseShape>;

/** The account steps on jobs, oldest first, for one job, one site or all; a step on a job the ledger no longer knows is left out. */
export function accountUses(db: DatabaseSync, filter: { jobId?: string; site?: string } = {}): AccountUse[] {
  const rows = db
    .prepare(`SELECT subject_id, kind, reason, change, at FROM core_events WHERE subject_kind = 'job' AND kind IN (${KIND_LIST.map(() => "?").join(", ")}) ORDER BY id`)
    .all(...KIND_LIST) as { subject_id: string; kind: Kind; reason: string; change: string; at: string }[];
  // The newest account made on a site: a site that rejected one and got another has a later one.
  const made = new Map<string, string>();
  const steps = rows.map((r) => {
    const { from, to } = JSON.parse(r.change) as { from: string; to: string };
    if (r.kind === "account_made") made.set(to, r.at);
    return { jobId: r.subject_id, kind: r.kind, site: to, email: from, confirmed: r.reason === CONFIRMED, at: r.at };
  });
  const names = new Map<string, AccountUse["job"] | null>();
  const jobOf = (id: string): AccountUse["job"] | null => {
    if (!names.has(id)) {
      try {
        const { company, role } = ledgerJob(db, id);
        names.set(id, { id, company, role });
      } catch {
        names.set(id, null);
      }
    }
    return names.get(id) ?? null;
  };
  return steps.flatMap((s) => {
    if ((filter.jobId !== undefined && s.jobId !== filter.jobId) || (filter.site !== undefined && s.site !== filter.site)) return [];
    const job = jobOf(s.jobId);
    return job ? [{ site: s.site, email: s.email, job, kind: s.kind, confirmed: s.confirmed, at: s.at, made: made.get(s.site) ?? null }] : [];
  });
}

export const JOB_ACCOUNT_COMMANDS: readonly Command[] = [
  reading({
    name: "list_job_accounts",
    title: "Portal accounts used by jobs",
    description: "Every step an agent took on a company portal's account (made, signed in, rejected), with the job, the site, the login email and whether the site confirmed it, oldest first. With job_id, that job's steps (refused for an unknown job); with site, that site's. Never a password.",
    givenBy: "user",
    input: z.strictObject({ job_id: z.string().optional(), site: z.string().optional() }),
    output: z.strictObject({ uses: z.array(accountUseShape) }),
    handle: (db, input) => {
      if (input.job_id !== undefined) ledgerJob(db, input.job_id);
      return { uses: accountUses(db, { ...(input.job_id === undefined ? {} : { jobId: input.job_id }), ...(input.site === undefined ? {} : { site: input.site.trim().toLowerCase() }) }) };
    },
  }),
];
