// The end of the setup: what is still open, and how Otium begins. Practising is chosen first, and
// sending real applications is asked once more, as on the Autopilot page.

import { useEffect, useRef, useState } from "react"

import { errorText } from "@/components/frame"
import { RestartNotice } from "@/components/restart-notice"
import { core } from "@/core/api"
import { modeOf, MODES, type Autopilot, type Mode, type Parts } from "@/core/autopilot-words"
import { changeProfile, readProfile } from "@/core/profile-state"
import { autopilotLacks, openSteps, readyWords, SHORT, withApplying, type Setup } from "@/core/setup-words"
import { Ask } from "@/ui/ask"
import { Button } from "@/ui/button"
import { OneOf } from "@/ui/choices"

/** The name of the check a lack was found by, which says nothing to the user. */
const CHECK = /^[a-z ]+: /

type Props = { s: Setup; parts: Parts; autopilot: Autopilot; /** Whether something saved needs a restart. */ restart: boolean; onBack: () => Promise<void>; onDone: () => Promise<void> }

export function Ready({ s, parts, autopilot, restart, onBack, onDone }: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [mode, setMode] = useState<Mode>(modeOf(autopilot) || "practise")
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<{ text: string; href?: string } | null>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [])
  const open = openSteps(s)
  const { title, text } = readyWords(s)
  // Autopilot needs all three; with something missing it would only wait.
  const begins = parts.search && parts.tailor && parts.apply && s.other.length === 0 && open.every((step) => step === "mail")

  const changes = begins && mode !== modeOf(autopilot)
  const begin = async (sure: boolean) => {
    try {
      if (changes) {
        const lacks = mode === "off" ? null : autopilotLacks((await readProfile()).profile)
        if (lacks) return setError(lacks)
        setError(null)
        if (mode === "send" && !sure) return setAsking(true)
        if (mode !== "off") await changeProfile((p) => ({ ...p, searches: withApplying(p.searches) }))
        await core.setAutopilot(mode === "off" ? { on: false } : { on: true, practice: mode === "practise" })
      }
      await onDone()
    } catch (e) {
      setAsking(false)
      setError({ text: errorText(e) })
    }
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-7">
      <div>
        <h1 ref={heading} tabIndex={-1} className="text-[clamp(2.125rem,3.6vw,3.25rem)] leading-[1.04] font-extrabold tracking-[-0.02em] text-balance outline-none">{title}</h1>
        <p className="mt-3 max-w-[56ch] text-[1.0625rem]">{text}{begins ? " How should Otium begin?" : parts.search ? " Jobs show up in your list as Otium finds them." : ""}</p>
      </div>
      {open.length > 0 ? (
        <ul aria-label="Steps left" className="max-w-2xl border-b-2 border-foreground">
          {open.map((step) => (
            <li key={step} className="border-t-2 border-foreground">
              <a href={`#setup/${step}`} className="flex min-h-14 items-center justify-between gap-4 rounded-lg py-3 font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring">
                {SHORT[step]} <span className="underline">Do it now</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {s.other.length > 0 ? <ul className="flex max-w-[62ch] flex-col gap-2">{s.other.map((l) => <li key={l.what} className="on-notice rounded-3xl bg-notice px-6 py-4 break-words text-notice-foreground"><strong>{l.what.replace(CHECK, "")}</strong> {l.fix}</li>)}</ul> : null}
      {begins ? <OneOf big name="How Otium begins" value={mode} options={MODES} onChange={(v) => { setMode(v as Mode); setAsking(false); setError(null) }} /> : null}
      {restart ? <RestartNotice /> : null}
      <div className="mt-auto flex flex-col items-start gap-4 pt-2">
        {error ? <p role="alert" className="max-w-[62ch] break-words text-destructive">{error.text}{error.href ? <> <a className="font-semibold underline" href={error.href}>Do it now</a></> : null}</p> : null}
        {asking ? (
          <Ask
            title="Send real applications?"
            text={`Otium writes a CV and letter for each good new job and sends up to ${autopilot.daily.limit} real applications a day in your name, without asking you first.${autopilot.practice ? " The jobs it practised on are sent too." : ""}`}
            yes="Yes, send applications"
            onYes={() => begin(true)}
            onNo={() => setAsking(false)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button look="main" onClick={() => begin(false)}>Open Otium</Button>
            <Button className="min-h-12 px-6" onClick={onBack}>Back</Button>
          </div>
        )}
      </div>
    </div>
  )
}
