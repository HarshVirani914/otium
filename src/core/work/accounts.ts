// The apply task's account commands: on a company portal that needs an account the agent
// signs up or in with the dedicated address, has the password typed and reads the
// verification link or code. The rules are accounts/site.ts's; this file ties them to a task.

import { z } from "zod";

import { accountOutcome, fillPassword, getAccount, getVerification, useReserveAddress, VERIFICATION_WINDOW_MINUTES, type Outcome, type SiteDeps, type SiteJob } from "../../accounts/site.ts";
import { AccountsError } from "../../accounts/vault.ts";
import { ApplyingError } from "../../applying/runbook.ts";
import type { Command, Hints } from "../command.ts";
import { accountUses, recordAccountStep } from "../job-accounts.ts";
import { Refusal } from "../refusal.ts";
import type { Change } from "../change.ts";
import type { Task } from "../tasks.ts";
import type { Toolkit } from "./stage.ts";

/** Everything of the account rules but the clock; null in a process without the vault. */
export type Accounts = Omit<SiteDeps, "now"> | null;

export const HAND_OVER = "report the task needs_you";

const account = {
  site: z.string(),
  email: z.string(),
  exists: z.boolean(),
  created: z.string().nullable(),
  confirmed: z.boolean(),
  reserve: z.boolean(),
  reserveAvailable: z.boolean(),
};

/** The jobs of this user that already used the site, for the agent to sign in instead of making a second account. */
// Ids and facts only: a company or a role is posting text, or another company's application on a shared host.
const usedBy = z.array(z.strictObject({ job: z.string(), step: z.enum(["made", "signed in", "rejected"]), confirmed: z.boolean(), at: z.string() }));
const STEP = { account_made: "made", account_signed_in: "signed in", account_rejected: "rejected" } as const;
/** The newest jobs are enough: the agent needs to know an account exists, not every job's history. */
const USED_BY_CAP = 5;

/** The words of a refusal reach the agent; anything else could carry what it must not read. */
async function refusing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AccountsError || error instanceof ApplyingError || error instanceof Refusal) throw new Refusal(error.message);
    console.error(`account command failed: ${error instanceof Error ? error.name : typeof error}`);
    throw new Refusal("The account command failed unexpectedly.");
  }
}

export function accountCommands<U>(kit: Toolkit<U>, held: (change: Change, task: Task, user: U) => { accounts: Accounts; job: Omit<SiteJob, "handOver" | "jobId"> }): Command[] {
  const command = <I extends z.ZodRawShape, O extends z.ZodRawShape>(
    definition: Hints & { name: string; title: string; description: string; input: I; output: O },
    work: (deps: SiteDeps, job: () => SiteJob, input: z.output<z.ZodObject<I>>) => Promise<object>,
    record: (change: Change, task: Task, result: Record<string, unknown>) => object | void = () => undefined,
  ): Command =>
    kit.slow(
      { ...definition, output: z.strictObject(definition.output) },
      {
        start(change, task, user, input) {
          const { accounts, job } = held(change, task, user);
          if (!accounts) throw new Refusal(`Accounts are used only through the service that holds the vault; ${HAND_OVER}.`);
          const at = new Date(change.at);
          return { deps: { ...accounts, now: () => at }, job: { ...job, jobId: task.jobId, handOver: HAND_OVER }, input };
        },
        work: ({ deps, job, input }) => refusing(() => work(deps, () => job, input)),
        record: (change, task, result) => record(change, task, result as Record<string, unknown>),
      },
    );
  return [
    command(
      {
        name: "get_account",
        destructive: false,
        idempotent: true,
        openWorld: true,
        title: "Account for this site",
        description:
          "The candidate account for the site open in the browser, which must be the job's own site. email is the address to sign in or up with, never the user's own. exists false: sign up with it and fill_password. confirmed false: the site has not taken the password yet. After every sign-up or sign-in, say what the site answered with account_outcome. usedBy lists the user's other jobs that already used this site: when it is not empty and exists is true, sign in with the email returned and fill_password, and never sign up a second account. The password is never shown.",
        input: {},
        output: { ...account, usedBy },
      },
      async (deps, job) => ({ ...(await getAccount(deps, job)), usedBy: [] }),
      (change, task, result) => {
        // One entry per job, its newest step, so one job's many sign-ins do not hide the job that made the account.
        const newest = new Map<string, ReturnType<typeof accountUses>[number]>();
        for (const u of accountUses(change.db, { site: String(result["site"]) })) {
          if (u.job.id !== task.jobId) newest.set(u.job.id, u);
        }
        const used = [...newest.values()]
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, USED_BY_CAP)
          .map((u) => ({ job: u.job.id, step: STEP[u.kind], confirmed: u.confirmed, at: u.at }));
        return { ...result, usedBy: used };
      },
    ),
    command(
      {
        name: "fill_password",
        destructive: true,
        idempotent: true,
        openWorld: true,
        title: "Type the site's password",
        description:
          "Click into the password field first: this empties it and types the site's password from the vault, making the account's entry on first use (created true: sign up with the email returned). Call it again for a confirm-password field and every later sign-in; on a password-reset form pass new_password true for the new password and again for its confirmation. Refused unless a password field on the job's own site is focused.",
        input: { new_password: z.boolean().optional().describe("true on a password-reset form only.") },
        output: { site: z.string(), email: z.string(), created: z.boolean() },
      },
      async (deps, job, input) => ({ ...(await fillPassword(deps, job, input.new_password === true)), reset: input.new_password === true }),
      (change, task, result) => {
        const { reset, ...answer } = result as { reset: boolean } & Record<string, unknown>;
        // The account exists from here on, whether or not the agent gets to report what the site said: a CAPTCHA
        // after the sign-up form leaves a job that needs the user and no other trace of the account.
        if (answer["created"] === true && !reset) recordAccountStep(change, task.jobId, "signed-up", { site: String(answer["site"]), email: String(answer["email"]), confirmed: false });
        return answer;
      },
    ),
    command(
      {
        name: "account_outcome",
        destructive: true,
        idempotent: true,
        openWorld: true,
        title: "What the site said to the password",
        description:
          "After every sign-up or sign-in, with the site's page still open: signed-up when it confirmed the new account or sent its verification mail, signed-in when you are in, rejected when it refused the email and password. Follow next.",
        input: { outcome: z.enum(["signed-up", "signed-in", "rejected"]) },
        output: { ...account, next: z.string() },
      },
      async (deps, job, input) => ({ ...(await accountOutcome(deps, job, input.outcome)), outcome: input.outcome }),
      (change, task, result) => {
        const { outcome, loginEmail, ...answer } = result as { outcome: Outcome; loginEmail: string } & Record<string, unknown>;
        recordAccountStep(change, task.jobId, outcome, { site: String(answer["site"]), email: loginEmail, confirmed: answer["confirmed"] === true });
        return answer;
      },
    ),
    command(
      {
        name: "use_reserve_address",
        destructive: true,
        idempotent: true,
        openWorld: true,
        title: "Use the reserve address",
        description: "Only when the site refuses the account address: move the site's account to the reserve address with a new password, then sign up again with the email returned.",
        input: {},
        output: account,
      },
      (deps, job) => useReserveAddress(deps, job),
    ),
    command(
      {
        name: "get_verification",
        destructive: false,
        idempotent: true,
        openWorld: true,
        title: "Verification link or code",
        description: `The links to the job's own site and the codes in mail to the site's account address from its application system, received from since until now; nothing else of the mail. since is when you sent the form, at most ${VERIFICATION_WINDOW_MINUTES} minutes back. No mail yet: wait a minute and ask again, and report the task needs_you after about ten.`,
        input: { since: z.string().min(1).describe("ISO timestamp.") },
        output: {
          site: z.string(),
          email: z.string(),
          senders: z.array(z.string()),
          since: z.string(),
          until: z.string(),
          mails: z.array(z.strictObject({ receivedAt: z.string(), links: z.array(z.string()), codes: z.array(z.string()) })),
        },
      },
      (deps, job, input) => getVerification(deps, job, input.since),
    ),
  ];
}
