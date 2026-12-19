// The vault's accounts and logins, and the fixed password new sites sign up with. A password is
// fetched only when the user asks to see or copy it, hides again after a while, and a typed fixed
// password is cleared once stored.

import { useEffect, useState } from "react"
import { CheckIcon, CopyIcon, EyeIcon, EyeOffIcon, ExternalLinkIcon, KeyRoundIcon, PencilIcon } from "lucide-react"
import { vault, type VaultAccounts, type VaultLogin, type VaultView } from "@/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useLoad, LoadState, Nothing } from "@/components/shared"

/** How long a shown password stays on screen. */
const SHOW_MS = 30_000

export function VaultPage() {
  const { data, error, reload } = useLoad<VaultAccounts>(vault.vaultAccounts)
  const [editing, setEditing] = useState<{ site: string; email: string; password: string; again: string } | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const cli = useLoad<VaultView>(vault.vault)
  const [fixedValue, setFixedValue] = useState("")
  const [fixedShown, setFixedShown] = useState<string | null>(null)
  // The passwords on screen, by site; Show all fills it for every account.
  const [shown, setShown] = useState<Record<string, VaultLogin>>({})
  const anyShown = Object.keys(shown).length > 0
  const [copied, setCopied] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  // A shown password hides itself again after a while.
  useEffect(() => {
    if (!anyShown) return
    const timer = window.setTimeout(() => setShown({}), SHOW_MS)
    return () => window.clearTimeout(timer)
  }, [shown, anyShown])
  useEffect(() => {
    if (fixedShown === null) return
    const timer = window.setTimeout(() => setFixedShown(null), SHOW_MS)
    return () => window.clearTimeout(timer)
  }, [fixedShown])
  const storeFixed = async () => {
    try {
      setFailure(null)
      const res = await vault.setFixed(fixedValue)
      setFixedValue("")
      setFixedShown(null)
      setSaved(`Fixed password stored for ${res.email}. Sites without an account yet sign up with it; existing accounts keep theirs.`)
      await reload()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
    }
  }
  const fixedPassword = async (): Promise<string | null> => {
    try {
      setFailure(null)
      return (await vault.fixedLogin()).password
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
      return null
    }
  }
  const showAll = async () => {
    if (!data) return
    const logins = await Promise.all(data.sites.map((s) => login(s.site)))
    setShown(Object.fromEntries(logins.filter((l): l is VaultLogin => l !== null).map((l) => [l.site, l])))
  }

  const login = async (site: string): Promise<VaultLogin | null> => {
    try {
      setFailure(null)
      return await vault.vaultLogin(site)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
      return null
    }
  }
  const save = async () => {
    if (!editing) return
    if (editing.password !== editing.again) return setFailure("The two passwords differ.")
    try {
      setFailure(null)
      const res = await vault.vaultUpdate({ site: editing.site, email: editing.email, ...(editing.password ? { password: editing.password } : {}) })
      setEditing(null)
      setShown({})
      setSaved(`${res.site}: ${res.passwordChanged ? "email and password saved" : "email saved"}. The agent signs in with it from now on.`)
      await reload()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : String(e))
    }
  }
  const copy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(key)
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500)
  }

  return (
    <div className="flex flex-col gap-4">
      <LoadState error={error} loading={data === null && error === null} />
      {failure ? (
        <Alert variant="destructive">
          <AlertTitle>Vault</AlertTitle>
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      ) : null}
      {saved ? (
        <Alert>
          <CheckIcon />
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>{saved}</AlertDescription>
        </Alert>
      ) : null}
      {editing ? (
        <Card>
          <CardHeader>
            <CardTitle>Change the login for {editing.site}</CardTitle>
            <CardDescription>
              Set what the account on the portal really uses. Leave the password empty to keep the stored one; change it here only
              after you changed it on the portal.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="vault-email">Email</FieldLabel>
                <Input id="vault-email" type="email" autoComplete="off" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="vault-password">New password</FieldLabel>
                <Input id="vault-password" type="password" autoComplete="new-password" value={editing.password} onChange={(e) => setEditing({ ...editing, password: e.target.value })} />
                <FieldDescription>At least 8 characters, no spaces.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="vault-again">New password again</FieldLabel>
                <Input id="vault-again" type="password" autoComplete="new-password" value={editing.again} onChange={(e) => setEditing({ ...editing, again: e.target.value })} />
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter className="gap-2">
            <Button onClick={() => void save()}>Save</Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </CardFooter>
        </Card>
      ) : null}
      {data ? (
        <Card>
          <CardHeader>
            <CardTitle>Fixed password</CardTitle>
            <CardDescription>
              {data.fixed
                ? `Set for ${data.fixed.email} on ${new Date(data.fixed.created).toLocaleString()}. Sites without an account yet sign up with it; a new one replaces it for new sites only.`
                : "Not set: each new site gets its own generated password. Set one to sign up everywhere with the same password."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (fixedValue) void storeFixed()
              }}
            >
              <Input
                type="password"
                autoComplete="new-password"
                aria-label="Fixed password, hidden"
                placeholder={data.fixed ? "Type a new one to replace it" : "At least 8 characters, no spaces"}
                value={fixedValue}
                onChange={(e) => setFixedValue(e.target.value)}
                className="min-w-48 max-w-sm flex-1"
              />
              <Button type="submit" disabled={!fixedValue}>
                <KeyRoundIcon data-icon="inline-start" />
                Store
              </Button>
              {data.fixed ? (
                <>
                  <code className="min-w-36 font-mono text-sm">{fixedShown ?? "••••••••••••"}</code>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={fixedShown ? "Hide fixed password" : "Show fixed password"}
                    onClick={() => (fixedShown ? setFixedShown(null) : void fixedPassword().then((p) => (p === null ? undefined : setFixedShown(p))))}
                  >
                    {fixedShown ? <EyeOffIcon /> : <EyeIcon />}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Copy fixed password"
                    onClick={() => void fixedPassword().then((p) => (p === null ? undefined : copy("password:fixed", p)))}
                  >
                    {copied === "password:fixed" ? <CheckIcon /> : <CopyIcon />}
                  </Button>
                </>
              ) : null}
            </form>
          </CardContent>
        </Card>
      ) : null}
      {data ? (
        <Card>
          <CardHeader>
            <CardTitle>Portal accounts</CardTitle>
            <CardDescription>
              The accounts the agent made, with the email it signed up with. Show or copy a password to sign in yourself; a shown
              password hides again after {SHOW_MS / 1000} seconds.
            </CardDescription>
            {data.sites.length > 0 ? (
              <CardAction>
                <Button size="sm" variant="outline" onClick={() => (anyShown ? setShown({}) : void showAll())}>
                  {anyShown ? <EyeOffIcon data-icon="inline-start" /> : <EyeIcon data-icon="inline-start" />}
                  {anyShown ? "Hide all" : "Show all"}
                </Button>
              </CardAction>
            ) : null}
          </CardHeader>
          <CardContent>
            {data.sites.length === 0 ? (
              <Nothing icon={KeyRoundIcon} title="No accounts yet" text="Portal accounts the agent creates appear here." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Site</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Password</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Jobs</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.sites.map((s) => {
                    const open = shown[s.site] ?? null
                    return (
                      <TableRow key={s.site}>
                        <TableCell className="font-medium">
                          <a className="inline-flex items-center gap-1 hover:underline" href={`https://${s.site}`} target="_blank" rel="noreferrer noopener">
                            {s.site}
                            <ExternalLinkIcon className="size-3" />
                          </a>
                          {s.confirmed ? null : (
                            <Badge variant="outline" className="ml-2">
                              not confirmed
                            </Badge>
                          )}
                          {s.usesFixed ? (
                            <Badge variant="secondary" className="ml-2">
                              fixed password
                            </Badge>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Button size="sm" variant="ghost" onClick={() => void copy(`email:${s.site}`, s.email)}>
                            {s.email}
                            {copied === `email:${s.site}` ? <CheckIcon data-icon="inline-end" /> : <CopyIcon data-icon="inline-end" />}
                          </Button>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <code className="min-w-36 font-mono text-sm">{open ? open.password : "••••••••••••"}</code>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={open ? "Hide password" : "Show password"}
                              onClick={() =>
                                open
                                  ? setShown(({ [s.site]: _, ...rest }) => rest)
                                  : void login(s.site).then((l) => l && setShown((all) => ({ ...all, [l.site]: l })))
                              }
                            >
                              {open ? <EyeOffIcon /> : <EyeIcon />}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Change login"
                              onClick={() => {
                                setSaved(null)
                                setEditing({ site: s.site, email: s.email, password: "", again: "" })
                              }}
                            >
                              <PencilIcon />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Copy password"
                              onClick={() => void login(s.site).then((l) => l && copy(`password:${s.site}`, l.password))}
                            >
                              {copied === `password:${s.site}` ? <CheckIcon /> : <CopyIcon />}
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{new Date(s.created).toLocaleString()}</TableCell>
                        <TableCell className="text-sm">
                          {s.jobs.length === 0 ? <span className="text-muted-foreground">No job recorded</span> : null}
                          {s.jobs.map((j) => (
                            <div key={j.id}>
                              {j.company}, {j.role} <span className="text-muted-foreground">({new Date(j.at).toLocaleDateString()})</span>
                            </div>
                          ))}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
          {cli.data ? (
            <CardFooter className="text-sm text-muted-foreground">
              Also in a terminal: <code className="ml-1 font-mono">{cli.data.command}</code>
            </CardFooter>
          ) : null}
        </Card>
      ) : null}
    </div>
  )
}
