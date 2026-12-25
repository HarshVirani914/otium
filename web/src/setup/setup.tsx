// The guided setup: a full page of its own that asks for what the chosen parts of Otium need, one
// question at a time, beside a sun that rises with every step. Owns the way through; the address
// names the open step, so that the browser's Back works, and the service keeps it for the next time.

import { useEffect, useState } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { core } from "@/core/api"
import type { Autopilot, Parts } from "@/core/autopilot-words"
import { after, before, dotsOf, openSteps, sunAt, TITLES, whereLine, type Place, type Setup } from "@/core/setup-words"
import { cn } from "@/lib/utils"
import { homeOf } from "@/routes"
import { Answers } from "@/setup/answers"
import { Base } from "@/setup/base"
import { Browser } from "@/setup/browser"
import { Choose } from "@/setup/choose"
import { Cv } from "@/setup/cv"
import { Look } from "@/setup/look"
import { Mail } from "@/setup/mail"
import { Ready } from "@/setup/ready"
import type { Nav } from "@/setup/step"
import { Writer } from "@/setup/writer"
import { Logo } from "@/sky/logo"
import { Sunrise } from "@/sky/sunrise"

const STEPS = { look: Look, writer: Writer, cv: Cv, base: Base, answers: Answers, mail: Mail, browser: Browser }

type Props = { /** The step the address names; empty for the one the user stopped at. */ named: string; setup: { data: Setup | null; error: string | null; refresh: () => Promise<void> }; autopilot: { data: Autopilot | null; refresh: () => Promise<void> } }

export function SetupPage({ named, setup, autopilot }: Props) {
  const s = setup.data
  const parts = autopilot.data?.parts
  if (!s || !parts) return setup.error ? <p role="alert" className="p-10 text-destructive">{setup.error}</p> : <Skeleton className="m-10 h-96" />
  return <Way named={named} s={s} parts={parts} setup={setup} autopilot={autopilot} />
}

function Way({ named, s, parts, setup, autopilot }: Props & { s: Setup; parts: Parts }) {
  const names = s.steps.map((x) => x.step)
  const at: Place = named === "choose" || named === "ready" || names.some((n) => n === named) ? (named as Place) : s.at
  const [picked, setPicked] = useState(Object.values(parts).filter(Boolean).length)
  const [restart, setRestart] = useState(false)
  useEffect(() => {
    document.title = `${at === "ready" ? "Ready" : TITLES[at]} | Otium`
  }, [at])

  const open = async (to: Place, later = s.later) => {
    await core.setSetup({ at: to, later })
    await setup.refresh()
    window.location.hash = `#setup/${to}`
  }
  const nav: Nav = {
    back: () => open(before(at, names)),
    later: at === "choose" || at === "ready" ? null : () => open(after(at, names), [...s.later, at]),
    done: async (check) => {
      if (check) await core.checkHealth()
      const lacks = (await core.setup()).steps.find((x) => x.step === at)?.lacks ?? []
      if (lacks.length === 0) await open(after(at, names), s.later.filter((x) => x !== at))
      return lacks
    },
  }
  const Current = at === "choose" || at === "ready" ? null : STEPS[at]
  return (
    <div className="flex min-h-svh flex-col lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <Sunrise sun={sunAt(at, names, picked)} className="h-36 shrink-0 sm:h-52 lg:sticky lg:top-0 lg:order-2 lg:h-svh" />
      <main className="flex min-w-0 flex-1 flex-col gap-8 px-4 py-6 sm:px-10 lg:px-14 lg:py-8">
        <div className="flex flex-col gap-5">
          <div className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-1">
            <span className="inline-flex items-center gap-2.5 font-heading text-2xl font-bold"><Logo className="size-7.5" /> Otium</span>
            <span role="status" className="ml-auto font-semibold tabular-nums">{whereLine(at, names)}</span>
            {at === "ready" ? null : <a href={homeOf(parts)} className="inline-flex min-h-11 items-center rounded-lg font-semibold underline outline-offset-2 focus-visible:outline-3">Finish later</a>}
          </div>
          <div aria-hidden className="flex h-4.75 items-end gap-2 border-b-2 border-foreground">
            {at === "choose" ? null : dotsOf(at, names, openSteps(s)).map((dot, i) => (
              <span key={names[i]} className={cn("h-4.25 w-8.5 rounded-t-full border-2 border-b-0", dot === "now" ? "border-sun bg-sun" : dot === "done" ? "border-foreground bg-foreground" : "border-foreground")} />
            ))}
          </div>
        </div>
        {at === "choose" ? <Choose parts={parts} first={s.needed} onPicked={setPicked} onStart={async () => {
          await autopilot.refresh()
          const now = await core.setup()
          await open(after("choose", now.steps.map((x) => x.step)))
        }} /> : null}
        {Current ? <Current key={at} nav={nav} parts={parts} onRestart={() => setRestart(true)} /> : null}
        {at === "ready" ? <Ready s={s} parts={parts} autopilot={autopilot.data!} restart={restart} onBack={nav.back} onDone={async () => {
          await core.setSetup({ finished: true })
          await Promise.all([setup.refresh(), autopilot.refresh()])
          window.location.hash = homeOf(parts)
        }} /> : null}
      </main>
    </div>
  )
}

/** What each step is given. */
export type StepProps = { nav: Nav; parts: Parts; /** Something was saved that Otium reads only when it starts. */ onRestart: () => void }
