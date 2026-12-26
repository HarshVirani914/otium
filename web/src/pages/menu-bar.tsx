// The small panel under the sun in the Mac's menu bar: how the day stands, what needs the user and
// what is next, with a pause. Everything else is one click away in the app's window. It is a page of
// the dashboard, so that it says the same in the same words.

import { useEffect, useRef, useState, type MouseEvent } from "react"

import { errorText } from "@/components/frame"
import { core } from "@/core/api"
import { modeOf, panelOf } from "@/core/autopilot-words"
import { macApp, useMacApp } from "@/core/mac-app"
import { usePoll } from "@/lib/use-poll"
import { cn } from "@/lib/utils"
import { Ask } from "@/ui/ask"
import { Button } from "@/ui/button"

const POLL_MS = 5000
const LINE_MS = 30_000

/** Opens a page in the app's window; in a browser the link is followed as any other. */
const inWindow = (hash: string) => (e: MouseEvent) => {
  if (!macApp) return
  e.preventDefault()
  void macApp.open(hash)
}

export function MenuBarPage() {
  const autopilot = usePoll(core.autopilot, POLL_MS)
  const waiting = usePoll(core.needsYou, POLL_MS)
  const line = usePoll(core.nextInLine, LINE_MS)
  const newer = useMacApp()?.update?.kind === "newer"
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const whole = useRef<HTMLElement>(null)

  useEffect(() => {
    document.title = "Otium"
    const el = whole.current
    if (!el || !macApp) return
    const watch = new ResizeObserver(() => void macApp?.fit(el.offsetHeight))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const a = autopilot.data
  const mode = a ? modeOf(a) : ""
  const says = panelOf(a, waiting.data?.jobs.length ?? 0, autopilot.error !== null)
  const needs = waiting.data?.jobs[0]
  const more = (waiting.data?.jobs.length ?? 0) - 1
  const next = line.data?.jobs[0]

  const turn = async (on: boolean) => {
    try {
      await core.setAutopilot({ on })
      setError(null)
      setAsking(false)
      await autopilot.refresh()
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <main ref={whole} className="bg-background">
      <header className={cn("relative px-5.5 pt-5 pb-7", says.resting ? "bg-[#0b1230] text-white" : "bg-[#ffc83d] text-[#0b1230]")}>
        <h1 className="text-[1.625rem] leading-[1.15] font-bold text-balance">{says.title}</h1>
        <p role="status" className="mt-1 font-medium break-words">{says.text}</p>
        {a && mode === "send" ? (
          <div aria-hidden className="absolute inset-x-5.5 bottom-0 flex h-2 items-end justify-between gap-px">
            {Array.from({ length: a.daily.limit }, (_, i) => (
              <span key={i} className={cn("h-full max-w-4 min-w-0 flex-1 rounded-t-full border-[1.5px] border-b-0 border-current", i < a.daily.sent && "bg-current")} />
            ))}
          </div>
        ) : null}
      </header>
      <div className="px-5.5 pt-2 pb-5">
        {needs ? <Row href={`#job=${encodeURIComponent(needs.job.id)}`} title={`${needs.job.company} needs you`} text={needs.why} /> : null}
        {more > 0 ? <Row href="#needs-you" title={more === 1 ? "One more job needs you" : `${more} more jobs need you`} /> : null}
        {next ? <Row href="#autopilot" title={line.data?.scores.length === 1 ? "One job in line" : `${line.data?.scores.length} jobs in line`} text={`Best match: ${next.title} at ${next.company}`} /> : null}
        {newer ? <Row href="#settings" title="A new version of Otium is out" text="See what it changes" /> : null}
        {asking ? (
          <div className="pt-3">
            <Ask title="Send again?" text="Real applications go out again, best matches first." yes="Yes, go on" onYes={() => turn(true)} onNo={() => setAsking(false)} />
          </div>
        ) : (
          <div className="flex flex-wrap gap-2.5 pt-3.5">
            <Button look="primary" className="min-h-11 px-5" onClick={() => (macApp ? macApp.open() : window.location.assign("#jobs"))}>Open Otium</Button>
            {a?.on ? <Button className="min-h-11" onClick={() => turn(false)}>Pause</Button> : null}
            {a && !a.on && a.answered ? <Button className="min-h-11" onClick={() => (a.practice ? turn(true) : setAsking(true))}>Go on</Button> : null}
          </div>
        )}
        {error ? <p role="alert" className="mt-3 text-sm break-words text-destructive">{error}</p> : null}
      </div>
    </main>
  )
}

function Row({ href, title, text }: { href: string; title: string; text?: string }) {
  return (
    <div className="border-b-2 py-1">
      <a href={href} onClick={inWindow(href)} className="group -mx-2 block rounded-lg px-2 py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring">
        <strong className="block font-heading text-[1.0625rem] font-bold group-hover:underline">{title}</strong>
        {text ? <span className="line-clamp-2 text-muted-foreground">{text}</span> : null}
      </a>
    </div>
  )
}
