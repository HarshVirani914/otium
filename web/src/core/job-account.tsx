// The portal account a job used, as one line that shows its password when asked. Fetching it and
// hiding it again is passwords.ts's; it is never part of what the core says about a job.

import type { AccountUse } from "@/core/api"
import { usePasswords } from "@/core/passwords"
import { Button } from "@/ui/button"

const day = (iso: string): string => new Date(iso).toLocaleDateString()

/** The newest step of each site, for the job's own steps. */
export function latestPerSite(uses: AccountUse[]): AccountUse[] {
  const bySite = new Map<string, AccountUse>()
  for (const u of uses) bySite.set(u.site, u)
  return [...bySite.values()]
}

/** "Account on <site>: <email>, made <date>, confirmed yes/no", for each site the job used. */
export function JobAccounts({ uses }: { uses: AccountUse[] }) {
  if (uses.length === 0) return null
  return (
    <ul className="flex flex-col gap-1" aria-label="Portal accounts this job used">
      {latestPerSite(uses).map((u) => (
        <li key={u.site}>
          <AccountLine use={u} />
        </li>
      ))}
    </ul>
  )
}

function AccountLine({ use }: { use: AccountUse }) {
  // A rejected sign-in on an account the site never took: the vault dropped it, so there is no password to show.
  const gone = use.kind === "account_rejected" && !use.confirmed
  const { shown, failed, show, hide } = usePasswords()
  const password = shown[use.site]
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="min-w-0 break-words">
        Account on {use.site}: {use.email}
        {use.made ? `, made ${day(use.made)}` : ""}, confirmed {use.confirmed ? "yes" : "no"}
        {use.kind === "account_rejected" ? " (the site rejected the sign-in)" : ""}
      </span>
      {password ? <code className="font-semibold break-all">{password}</code> : null}
      {gone ? null : <Button look="quiet" className="underline" onClick={() => (password ? hide(use.site) : show(use.site))}>{password ? "Hide password" : "Show password"}</Button>}
      {failed ? <span role="alert" className="break-words text-destructive">{failed}</span> : null}
    </div>
  )
}
