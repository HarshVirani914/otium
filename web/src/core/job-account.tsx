// The portal account a job used, as one line with a click-guarded Show password. The password
// comes from the vault's own endpoint when asked, stays on screen a short while and is never
// part of what the core says about a job.

import { useEffect, useState } from "react"
import { EyeIcon, EyeOffIcon } from "lucide-react"

import { vault } from "@/api"
import { Button } from "@/components/ui/button"
import type { AccountUse } from "@/core/api"

/** How long a shown password stays on screen. */
const SHOW_MS = 30_000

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
  const [password, setPassword] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    if (password === null) return
    const timer = window.setTimeout(() => setPassword(null), SHOW_MS)
    return () => window.clearTimeout(timer)
  }, [password])
  const show = async () => {
    try {
      setFailure(null)
      setPassword((await vault.vaultLogin(use.site)).password)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>
        Account on {use.site}: {use.email}
        {use.made ? `, made ${day(use.made)}` : ""}, confirmed {use.confirmed ? "yes" : "no"}
        {use.kind === "account_rejected" ? " (the site rejected the sign-in)" : ""}
      </span>
      {gone ? null : password === null ? (
        <Button size="sm" variant="outline" onClick={() => void show()}>
          <EyeIcon data-icon="inline-start" />
          Show password
        </Button>
      ) : (
        <>
          <code className="font-mono">{password}</code>
          <Button size="sm" variant="ghost" aria-label="Hide password" onClick={() => setPassword(null)}>
            <EyeOffIcon />
          </Button>
        </>
      )}
      {failure ? <span className="text-destructive">{failure}</span> : null}
    </div>
  )
}
