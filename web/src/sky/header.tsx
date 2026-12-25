// The header of every page: the sky of the hour with the navigation and the page's title. On Jobs
// it is higher and shows the day: the sun, one mark per application sent today along the hours,
// and in words how many went out and how many still can. The readings are day.ts's.

import { useEffect, useState, type CSSProperties } from "react"

import { cn } from "@/lib/utils"
import type { Autopilot } from "@/core/api"
import { dailyLine } from "@/core/autopilot-words"
import { useParts } from "@/core/parts"
import { homeOf, NAV, partOf, viewsOf, type Route } from "@/routes"
import { alongDay, headlineOf, hourOf, marksOf, skyOf, sunOf, type Sky } from "@/sky/day"
import { Logo } from "@/sky/logo"

const CLOCK_MS = 60_000
const HOURS = [8, 11, 14, 17]

// The ink reads on the top and middle bands; no words reach the lowest one.
const SKIES: Record<Sky, { top: string; mid: string; low: string; ink: string }> = {
  morning: { top: "#9fd0ff", mid: "#c9e2fb", low: "#ffd3bd", ink: "#0b1230" },
  afternoon: { top: "#6fc3ff", mid: "#98d5ff", low: "#c8e9ff", ink: "#0b1230" },
  evening: { top: "#33276f", mid: "#7b3a8c", low: "#f0899a", ink: "#ffffff" },
  night: { top: "#050b1c", mid: "#0d1838", low: "#182a5c", ink: "#eef2fb" },
}

/** The time, a minute old at most. */
function useClock(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const again = () => setNow(new Date())
    const timer = window.setInterval(again, CLOCK_MS)
    document.addEventListener("visibilitychange", again)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", again)
    }
  }, [])
  return now
}

/** What Autopilot is doing, in as few words as its button has room for. */
function autopilotWords(a: Autopilot | null, unreachable: boolean): string {
  if (unreachable) return "Not answering"
  if (a === null) return "Autopilot"
  if (!a.on && !a.now) return "Autopilot is off"
  return a.waits ? "Autopilot waits" : a.practice ? "Autopilot practises" : "Autopilot is on"
}

type Props = { route: Route; autopilot: Autopilot | null; unreachable: boolean; waiting: number; /** What the page says of itself, in place of its name. */ says?: { title: string; text: string } | null }

export function SkyHeader({ route, autopilot, unreachable, waiting, says }: Props) {
  const parts = useParts()
  const open = (view: Route["view"]) => {
    const part = partOf(view)
    return part === null || parts[part]
  }
  const now = useClock()
  const sky = SKIES[skyOf(hourOf(now))]
  const page = NAV.find((n) => n.view === route.view)!
  const day = route.view === "jobs" && route.tab !== "searches" && open("jobs")
  const tab = viewsOf(route.view).find((t) => t.id === route.tab)
  return (
    <>
      <header
        className={cn("relative isolate flex shrink-0 flex-col overflow-hidden bg-(--top) text-(--ink) outline-(--ink)", day ? "min-h-78" : "min-h-53")}
        style={{ "--top": sky.top, "--mid": sky.mid, "--low": sky.low, "--ink": sky.ink } as CSSProperties}
      >
        {day ? <Horizon now={now} sent={autopilot?.sent ?? []} /> : <div aria-hidden className="absolute inset-x-0 bottom-3.5 -z-10 h-[7px] bg-(--low)" />}
        {route.view === "autopilot" && autopilot ? <Places {...autopilot.daily} /> : null}
        <nav aria-label="Main" className="flex flex-wrap items-center gap-x-5 gap-y-0 px-4 pt-3 text-sm font-semibold sm:px-10 sm:pt-4.5 md:gap-x-7">
          <a href={homeOf(parts)} className="inline-flex min-h-11 items-center gap-2.5 rounded-lg font-heading text-2xl font-bold outline-offset-2 focus-visible:outline-3 md:mr-3">
            <Logo className="size-7.5" />
            Otium
          </a>
          {NAV.filter((n) => n.view !== "autopilot" && open(n.view)).map((n) => (
            <a
              key={n.view}
              href={n.href}
              aria-current={n.view === route.view ? "page" : undefined}
              className={cn(
                "group inline-flex min-h-11 items-center gap-2 rounded-lg outline-offset-2 focus-visible:outline-3",
                n.view === "settings" && "md:ml-auto",
              )}
            >
              <span className="decoration-3 underline-offset-7 group-hover:underline group-aria-[current=page]:underline">{n.label}</span>
              {n.view === "applications" && waiting > 0 && !day ? <span className="grid h-6 min-w-6 place-items-center rounded-full bg-notice px-1.5 text-xs text-notice-foreground tabular-nums"><span className="sr-only">, needing you: </span>{waiting}</span> : null}
            </a>
          ))}
          {open("autopilot") ? <a href="#autopilot" role="status" aria-current={route.view === "autopilot" ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-full bg-(--ink) px-4.5 text-(--top) decoration-2 underline-offset-4 outline-offset-3 hover:underline focus-visible:outline-3">
            {autopilotWords(autopilot, unreachable)}
          </a> : null}
        </nav>
        {day ? <Today now={now} autopilot={autopilot} unreachable={unreachable} waiting={waiting} /> : <Title page={says?.title ?? (route.view === "jobs" ? tab?.label : undefined) ?? page.label} about={says?.text ?? viewsOf(route.view).find((t) => t.id === route.tab)?.about ?? (route.view === "settings" ? "Only what belongs to the app itself. Everything else sits where you use it." : "Whether Otium applies by itself, and what it is applying to")} />}
      </header>
      {day ? (
        <div aria-hidden className="relative h-6.5 shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
          {HOURS.map((h) => (
            <span key={h} className="absolute top-1 -translate-x-1/2" style={{ left: `${alongDay(h)}%` }}>{h}:00</span>
          ))}
        </div>
      ) : null}
    </>
  )
}

/** One mark on the horizon for each application the day has room for, filled once it is used. */
function Places(daily: Autopilot["daily"]) {
  const { limit, used } = daily
  return (
    <div role="img" aria-label={dailyLine(daily)} className="absolute inset-x-4 bottom-0 -z-10 flex h-3.5 items-end justify-between gap-px sm:inset-x-10">
      {Array.from({ length: limit }, (_, i) => (
        <span key={i} className={cn("h-full max-w-7 min-w-0 flex-1 rounded-t-full", i < used ? "bg-(--ink)" : "border-(--ink) shadow-[inset_0_0_0_2px_var(--ink)]")} />
      ))}
    </div>
  )
}

function Title({ page, about }: { page: string; about: string }) {
  return (
    <div className="px-4 pt-3.5 pb-14 sm:px-10">
      <h1 className="text-[clamp(1.875rem,4vw,2.625rem)] leading-[1.08] font-bold tracking-[-0.02em] text-balance">{page}</h1>
      <p className="mt-1 max-w-[62ch] text-[1.0625rem] font-medium">{about}</p>
    </div>
  )
}

function Today({ now, autopilot, unreachable, waiting }: Omit<Props, "route" | "says"> & { now: Date }) {
  const sentToday = marksOf(autopilot?.sent ?? [], now).length
  const { title, text, needs } = headlineOf({ autopilot, sentToday, waiting, unreachable })
  return (
    <div className="max-w-200 px-4 pt-5 pb-32 sm:px-10 md:w-3/5 md:pb-20">
      <h1 className="min-h-[1.04em] text-[clamp(2.125rem,4vw,3.125rem)] leading-[1.04] font-bold tracking-[-0.02em] text-balance">{title}</h1>
      <p role="status" className="mt-2.5 text-[1.0625rem] font-medium break-words">
        {text} {needs ? <a href="#needs-you" className="inline-block font-bold underline outline-offset-2 focus-visible:outline-3">{needs}</a> : null}
      </p>
    </div>
  )
}

/** The bands of the sky, the sun cut by the horizon, and a mark for each application sent today. */
function Horizon({ now, sent }: { now: Date; sent: string[] }) {
  const sun = sunOf(hourOf(now))
  const marks = marksOf(sent, now)
  return (
    <>
      <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-32 bg-(--mid)" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-17.5 bg-(--low)" />
      <div
        aria-hidden
        className="absolute bottom-[calc(var(--rise)*var(--size)/168)] left-(--along) -z-10 size-[calc(var(--size)*1px)] -translate-x-1/2 rounded-full [--size:96] md:[--size:168]"
        style={{ "--rise": `${sun.y}px`, "--along": `${sun.x}%`, background: sun.moon ? "#e6ebfa" : "#ff4d1f" } as CSSProperties}
      />
      <div aria-hidden className="absolute inset-x-0 bottom-7 -z-10 h-1.5 bg-(--low) md:bottom-12 md:h-[9px]" />
      <div role="img" aria-label={marks.length === 0 ? "No application sent today" : `${marks.length} ${marks.length === 1 ? "application" : "applications"} sent today, shown along the hours of the day`} className="absolute inset-x-0 bottom-0 -z-10 h-4.5">
        {marks.map((x, i) => (
          <span key={i} className="absolute bottom-0 h-4.25 w-8.5 -translate-x-1/2 rounded-t-full border-2 border-b-0 border-(--low) bg-(--ink)" style={{ left: `${x}%` }} />
        ))}
      </div>
    </>
  )
}
