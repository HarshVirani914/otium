// The setup's step for the mailbox: an address and its password, tried at once. Mailflare, a second
// address and the model that reads mail are on the Profile page.

import { useState } from "react"

import { control, type SettingsView } from "@/api"
import { Skeleton } from "@/components/ui/skeleton"
import { readProfile } from "@/core/profile-state"
import { mailHint, mailServer, TITLES } from "@/core/setup-words"
import { usePoll } from "@/lib/use-poll"
import type { StepProps } from "@/setup/setup"
import { Step } from "@/setup/step"
import { Button } from "@/ui/button"
import { TextField } from "@/ui/field"

const PORT = 993

export function Mail(props: StepProps) {
  const settings = usePoll(control.settings, 0)
  const secrets = usePoll(control.secrets, 0)
  const profile = usePoll(readProfile, 0)
  // The profile only suggests the address, so the step does without it.
  if (!settings.data || !secrets.data || (!profile.data && !profile.error)) return settings.error ?? secrets.error ? <p role="alert" className="text-destructive">{settings.error ?? secrets.error}</p> : <Skeleton className="h-96" />
  const { mail } = settings.data
  const stored = mail.provider === "imap" ? secrets.data.imapPassword : mail.provider === "mailflare" && secrets.data.mailflareKey
  return <Fields {...props} mail={mail} stored={stored} address={profile.data?.profile.about.email ?? ""} />
}

function Fields({ nav, onRestart, mail, stored, address }: StepProps & { mail: SettingsView["mail"]; stored: boolean; address: string }) {
  // Held from the start: a mailbox that is saved here but does not sign in stays open to be put right.
  const [there, setThere] = useState(stored)
  const [user, setUser] = useState(mail.imapUser || address)
  const [host, setHost] = useState(mail.imapHost ?? "")
  const [key, setKey] = useState("")
  const about = "Company sites send codes and confirmations. Otium reads them to finish a form and to prove that it arrived."
  if (there) {
    return (
      <Step nav={nav} title={TITLES.mail} about={about} check going="Trying the mailbox">
        <p className="text-[1.375rem] leading-tight font-bold break-words">Otium reads the mail sent to {mail.address ?? mail.imapUser ?? "your address"}.</p>
        {mail.provider === "imap" ? <Button className="min-h-12 self-start px-6" onClick={() => setThere(false)}>Change the mailbox</Button> : <p>To use another mailbox, change it under <a className="underline" href="#profile/accounts">Profile, Accounts and mail</a>.</p>}
      </Step>
    )
  }
  const server = mailServer(user) || host.trim()
  const hint = mailHint(user)
  const save = async () => {
    await control.saveMail({ provider: "imap", address: user.trim(), imapHost: server, imapUser: user.trim(), imapPort: PORT })
    onRestart()
    // After the mailbox: saving another server forgets the password of the old one.
    await control.setSecret("imap-password", key)
    const r = await control.testMail()
    if (!r.ok) throw new Error(`The mailbox did not let Otium in: ${r.error ?? "it gave no answer"}`)
  }
  return (
    <Step key="change" nav={nav} title={TITLES.mail} about={about} going="Trying the mailbox" stuck={!user.includes("@") || server === "" || key.trim() === ""} onGo={save}>
      <div className="grid max-w-2xl gap-x-5 gap-y-4 sm:grid-cols-2">
        <TextField name="Your email address" type="email" autoComplete="email" value={user} onChange={setUser} hint={hint || undefined} className="sm:col-span-2" />
        {mailServer(user) === "" && user.includes("@") ? <TextField name="Mail server (IMAP)" placeholder="imap.example.com" value={host} onChange={setHost} hint="Your mail provider's help pages name it" className="sm:col-span-2" /> : null}
        <TextField name="Password for this mailbox" type="password" autoComplete="off" value={key} onChange={setKey} hint="Kept in your Mac's Keychain and never shown again" className="sm:col-span-2" />
      </div>
      <p className="max-w-[62ch]">Otium signs up on company sites with this address and reads only mail that comes to it. Without a mailbox it opens no accounts, and a job that needs one waits for you.</p>
    </Step>
  )
}
