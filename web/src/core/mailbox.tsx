// The mailbox Otium reads confirmation mails from, the address it signs up with, and the model that
// reads the mails. The mailbox's password or key goes to the Keychain and is never shown again.

import { useState } from "react"

import { control, type SettingsView } from "@/api"
import { Confirm } from "@/components/confirm"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { RestartNotice } from "@/components/restart-notice"
import { Skeleton } from "@/components/ui/skeleton"
import { ModelTest } from "@/core/model-test"
import { usePoll } from "@/lib/use-poll"
import { TopicsForm } from "@/pages/settings-topics"
import { Button } from "@/ui/button"
import { TextField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Part } from "@/ui/page"
import { Segments } from "@/ui/segments"

type Provider = "imap" | "mailflare" | "none"
type Stored = { imapPassword: boolean; mailflareKey: boolean }

const PROVIDERS: { value: Provider; label: string }[] = [
  { value: "imap", label: "My mailbox (IMAP)" },
  { value: "mailflare", label: "Mailflare" },
  { value: "none", label: "None" },
]

export function Mailbox() {
  const settings = usePoll(control.settings, 0)
  const secrets = usePoll(control.secrets, 0)
  const refresh = async () => void (await Promise.all([settings.refresh(), secrets.refresh()]))
  return (
    <Part title="The mailbox it reads" about="Otium opens accounts with an address of its own and reads their codes and the companies' answers here. It only reads, and only mail sent to that address.">
      {settings.data ? <MailForm s={settings.data} secrets={secrets.data} refresh={refresh} /> : settings.error ? <p role="alert" className="text-destructive">{settings.error}</p> : <Skeleton className="h-60" />}
      <div className="border-b">
        <Fold title="Who reads a confirmation mail">
          <div className="flex flex-col gap-6">
            <TopicsForm topics={["Mailbox"]} only={["models.mail", "models.mail_model"]} />
            <ModelTest role="mail" name="the mail reader" />
          </div>
        </Fold>
      </div>
    </Part>
  )
}

function MailForm({ s, secrets, refresh }: { s: SettingsView; secrets: Stored | null; refresh: () => Promise<void> }) {
  const m = s.mail
  const saved: Provider = m.provider === "imap" || m.provider === "mailflare" ? m.provider : "none"
  const [provider, setProvider] = useState<Provider>(saved)
  const [host, setHost] = useState(m.imapHost ?? "")
  const [user, setUser] = useState(m.imapUser ?? "")
  const [port, setPort] = useState(String(m.imapPort))
  const [flare, setFlare] = useState(m.mailflareUrl ?? "")
  const [address, setAddress] = useState(m.address ?? "")
  const [reserve, setReserve] = useState(m.reserve ?? "")
  const [key, setKey] = useState("")
  const [notice, setNotice] = useState<Notice>(null)
  const [restart, setRestart] = useState(false)

  const secret = provider === "imap" ? { id: "imap-password", word: "password", stored: secrets?.imapPassword ?? false } : { id: "mailflare-key", word: "key", stored: secrets?.mailflareKey ?? false }
  const act = async (failed: string, work: () => Promise<Notice>) => {
    setNotice(null)
    try {
      setNotice(await work())
    } catch (e) {
      setNotice({ tone: "error", title: failed, text: errorText(e) })
    }
  }
  const save = () =>
    act("Not everything was saved", async () => {
      const moved = secret.stored && provider === saved && (provider === "imap" ? host.toLowerCase() !== (m.imapHost ?? "").toLowerCase() || user.toLowerCase() !== (m.imapUser ?? "").toLowerCase() || (Number(port) || 993) !== m.imapPort : flare !== (m.mailflareUrl ?? ""))
      const mail = provider !== "none"
      await control.saveMail({
        provider,
        address: mail ? address : "",
        reserve: mail ? reserve : "",
        ...(provider === "imap" ? { imapHost: host, imapUser: user, imapPort: Number(port) || 993 } : {}),
        ...(provider === "mailflare" ? { mailflareUrl: flare } : {}),
      })
      setRestart(true)
      // After the mailbox: saving another server forgets the key of the old one.
      if (mail && key.trim()) await control.setSecret(secret.id, key)
      setKey("")
      await refresh()
      // That it is saved is said by the note on restarting.
      return moved && !key.trim() ? { tone: "info", title: `Type the new ${secret.word}`, text: "The stored one belonged to the old server and was removed, so it is never sent to the new one." } : null
    })
  const test = () =>
    act("That did not work", async () => {
      const r = await control.testMail()
      return r.ok ? { tone: "info", title: "Signed in", text: "The mailbox answers. No mail was opened." } : { tone: "error", title: "The mailbox did not sign in", text: r.error ?? "No answer." }
    })
  const forget = () =>
    act("Nothing changed", async () => {
      const { message } = await control.deleteSecret(secret.id)
      await refresh()
      return { tone: "info", title: `The ${secret.word} is forgotten`, text: message }
    })

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <Segments label="Where the mail is read" value={provider} options={PROVIDERS} onChange={(v) => { setProvider(v as Provider); setKey("") }} />
      {provider === "none" ? (
        <p className="max-w-[62ch]">Otium opens no accounts and reads no confirmation mails. A job that needs an account waits for you.</p>
      ) : (
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          {provider === "imap" ? (
            <>
              <TextField name="Login address" type="email" autoComplete="off" placeholder="you@example.com" value={user} onChange={setUser} />
              <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3">
                <TextField name="IMAP server" placeholder="imap.gmail.com" value={host} onChange={setHost} />
                <TextField name="Port" inputMode="numeric" value={port} onChange={setPort} />
              </div>
            </>
          ) : (
            <TextField name="Mailflare MCP address" type="url" placeholder="https://mailflare.example.workers.dev/mcp" value={flare} onChange={setFlare} className="sm:col-span-2" />
          )}
          <div className="flex flex-col items-start gap-1 sm:col-span-2">
            <TextField
              name={provider === "imap" ? "Mailbox password" : "Mailflare key"}
              type="password"
              autoComplete="new-password"
              value={key}
              onChange={setKey}
              placeholder={secret.stored ? "Type a new one to replace it" : "Paste it here"}
              hint={`${secret.stored ? `A ${secret.word} is stored in your Keychain.` : `No ${secret.word} is stored yet.`}${provider === "imap" ? " Gmail needs an app password." : ""}`}
              className="w-full"
            />
            {secret.stored ? (
              <Confirm title={`Forget the mailbox's ${secret.word}?`} about="It is removed from your Keychain, and Otium reads no mail until you store another one." confirm="Forget it" onConfirm={() => void forget()}>
                <Button look="quiet" className="-ml-3 underline">Forget the stored one</Button>
              </Confirm>
            ) : null}
          </div>
          <TextField name="Address Otium signs up with" type="email" autoComplete="off" placeholder="you+jobs@example.com" value={address} onChange={setAddress} hint="One that arrives in this mailbox, such as a plus address" />
          <TextField name="Second address, if you have one" type="email" autoComplete="off" value={reserve} onChange={setReserve} hint="For a site that already knows the first" />
        </div>
      )}
      <NoticeAlert notice={notice} />
      {restart ? <RestartNotice /> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" look="primary">Save the mailbox</Button>
        <Button disabled={provider === "none" || provider !== saved} onClick={test}>Test the saved one</Button>
      </div>
    </form>
  )
}
