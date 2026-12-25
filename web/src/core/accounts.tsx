// The accounts Otium opened on company portals, to sign in to oneself, and the one password new
// sites may share. Fetching a password is passwords.ts's; a password typed here is cleared once stored.

import { useRef, useState } from "react"
import { ExternalLinkIcon } from "lucide-react"

import { vault, type VaultAccounts, type VaultView } from "@/api"
import { LoadState, useLoad } from "@/components/shared"
import { FIXED, SHOW_MS, usePasswords } from "@/core/passwords"
import { Button } from "@/ui/button"
import { TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Part } from "@/ui/page"

type Site = VaultAccounts["sites"][number]
type Passwords = ReturnType<typeof usePasswords>

const HIDDEN = "••••••••••••"
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })

export function Accounts() {
  const { data, error, reload } = useLoad<VaultAccounts>(vault.vaultAccounts)
  const cli = useLoad<VaultView>(vault.vault)
  const passwords = usePasswords()
  const [editing, setEditing] = useState<string | null>(null)
  const [said, setSaid] = useState("")
  const sites = data?.sites ?? []
  const all = sites.map((s) => s.site)
  const allShown = all.every((s) => s in passwords.shown)
  return (
    <Part title="Accounts on company sites" about="Otium opened these because the company asked for an account. They are yours: use them to sign in.">
      <LoadState error={error} loading={data === null && error === null} />
      {data && sites.length === 0 ? <p className="text-muted-foreground">None yet. An account appears here as soon as Otium has to open one.</p> : null}
      {sites.length > 0 ? (
        <div>
          <ul aria-label="Accounts">
            {sites.map((s) => (
              <li key={s.site} className="flex flex-col gap-4 border-t-2 border-foreground py-4">
                <Account site={s} passwords={passwords} onEdit={() => { setSaid(""); setEditing(s.site) }} />
                {editing === s.site ? (
                  <ChangeLogin
                    site={s}
                    onClose={() => setEditing(null)}
                    onSaved={async (text) => {
                      setEditing(null)
                      passwords.hide(s.site)
                      setSaid(text)
                      await reload()
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t-2 border-foreground pt-4">
            <Button onClick={() => (allShown ? passwords.hide(...all) : passwords.show(...all))}>{allShown ? "Hide all" : "Show all"}</Button>
            <p className="text-muted-foreground">A password you show hides again after {SHOW_MS / 1000} seconds.</p>
          </div>
        </div>
      ) : null}
      {passwords.failed ? <p role="alert" className="break-words text-destructive">{passwords.failed}</p> : null}
      <div role="status" className="empty:hidden">{said}</div>
      {data ? (
        <div className="border-b">
          <Fold title="One password for new sites" aside={data.fixed ? "On" : "Off"}>
            <Shared fixed={data.fixed} passwords={passwords} onStored={reload} />
          </Fold>
          {cli.data ? (
            <Fold title="See them in a terminal">
              <p>Run <code className="font-mono break-all">{cli.data.command}</code></p>
            </Fold>
          ) : null}
        </div>
      ) : null}
    </Part>
  )
}

function Account({ site: s, passwords, onEdit }: { site: Site; passwords: Passwords; onEdit: () => void }) {
  const password = passwords.shown[s.site]
  const facts = [`Opened ${day(s.created)}`, s.confirmed ? "" : "address not confirmed yet", s.usesFixed ? "shares the password for new sites" : ""].filter(Boolean).join(", ")
  return (
    <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
      <div className="min-w-0 flex-[1_1_16rem]">
        <h3 className="text-xl leading-tight font-bold break-words">
          <a className="inline-flex items-center gap-1.5 rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring" href={`https://${s.site}`} target="_blank" rel="noreferrer noopener">
            {s.site}
            <ExternalLinkIcon aria-hidden className="size-4 shrink-0" />
          </a>
        </h3>
        <p className="break-all">{s.email}</p>
        <p className="mt-1 text-muted-foreground">{facts}</p>
        {s.jobs.map((j) => (
          <p key={j.id} className="break-words text-muted-foreground">For {j.role} at {j.company}</p>
        ))}
      </div>
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-2">
        <code className="min-h-7 text-[1.0625rem] font-semibold break-all">{password ?? <><span aria-hidden>{HIDDEN}</span><span className="sr-only">Password hidden</span></>}</code>
        <div className="flex flex-wrap gap-2">
          <Button aria-label={`${password ? "Hide" : "Show"} the password for ${s.site}`} onClick={() => (password ? passwords.hide(s.site) : passwords.show(s.site))}>{password ? "Hide" : "Show"}</Button>
          <Button aria-label={`Copy the password for ${s.site}`} onClick={() => passwords.copy(s.site)}>{passwords.copied === `password ${s.site}` ? "Copied" : "Copy"}</Button>
          <Button look="quiet" className="underline" aria-label={`Copy the address for ${s.site}`} onClick={() => passwords.copyAddress(s.site, s.email)}>{passwords.copied === `address ${s.site}` ? "Copied" : "Copy address"}</Button>
          <Button look="quiet" className="underline" aria-label={`Change the login for ${s.site}`} onClick={onEdit}>Change</Button>
        </div>
      </div>
    </div>
  )
}

function ChangeLogin({ site, onClose, onSaved }: { site: Site; onClose: () => void; onSaved: (said: string) => Promise<void> }) {
  const [email, setEmail] = useState(site.email)
  const [password, setPassword] = useState("")
  const [again, setAgain] = useState("")
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    if (password !== again) return setError("The two passwords differ.")
    try {
      const res = await vault.vaultUpdate({ site: site.site, email, ...(password ? { password } : {}) })
      await onSaved(`Saved the ${res.passwordChanged ? "address and password" : "address"} for ${res.site}. Otium signs in with it from now on.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <form
      aria-label={`Change the login for ${site.site}`}
      className="flex flex-col gap-4 rounded-3xl bg-card p-5 sm:p-7"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <p className="max-w-[60ch]">Change it on {site.site} first, then write down here what that account uses. Leave the password empty to keep the stored one.</p>
      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <TextField name="Address" type="email" autoComplete="off" value={email} onChange={setEmail} className="sm:col-span-2" />
        <TextField name="New password" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint="At least 8 characters, no spaces" />
        <TextField name="New password again" type="password" autoComplete="new-password" value={again} onChange={setAgain} />
      </div>
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" look="primary">Save the login</Button>
        <Button look="quiet" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}

function Shared({ fixed, passwords, onStored }: { fixed: VaultAccounts["fixed"]; passwords: Passwords; onStored: () => Promise<void> }) {
  const [typed, setTyped] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [said, setSaid] = useState("")
  const busy = useRef(false)
  const shown = passwords.shown[FIXED]
  const store = async () => {
    if (busy.current || typed === "") return
    busy.current = true
    try {
      const { email } = await vault.setFixed(typed)
      setTyped("")
      setError(null)
      passwords.hide(FIXED)
      setSaid(`Stored for ${email}. Accounts you already have keep theirs.`)
      await onStored()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      busy.current = false
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-[62ch]">{fixed ? `Set on ${day(fixed.created)} for ${fixed.email}. Sites without an account yet sign up with it.` : "Each new site gets a password of its own. Set one here to sign up everywhere with the same one."}</p>
      {fixed ? (
        <div className="flex flex-wrap items-center gap-2">
          <code className="mr-3 text-[1.0625rem] font-semibold break-all">{shown ?? <><span aria-hidden>{HIDDEN}</span><span className="sr-only">Password hidden</span></>}</code>
          <Button aria-label={`${shown ? "Hide" : "Show"} the password for new sites`} onClick={() => (shown ? passwords.hide(FIXED) : passwords.show(FIXED))}>{shown ? "Hide" : "Show"}</Button>
          <Button aria-label="Copy the password for new sites" onClick={() => passwords.copy(FIXED)}>{passwords.copied === `password ${FIXED}` ? "Copied" : "Copy"}</Button>
        </div>
      ) : null}
      <form
        className="flex max-w-md flex-wrap items-end gap-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          void store()
        }}
      >
        <TextField name={fixed ? "Replace it for new sites" : "Password for new sites"} type="password" autoComplete="new-password" value={typed} onChange={setTyped} className="flex-1" hint="At least 8 characters, no spaces" />
        <Button type="submit" className="mb-6" disabled={typed === ""}>Store it</Button>
      </form>
      <div role="status" className="empty:hidden">{said}</div>
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
    </div>
  )
}
