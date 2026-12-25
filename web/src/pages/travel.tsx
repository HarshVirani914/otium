// The jobs of a search one at a time, each filling the window with its place: hide it, have a CV
// written, apply, or leave it and go on, by button or by key, and take the last step back. What the
// steps do is the Jobs page's, applying with its question before anything is sent included; which
// job comes next is travel.ts's. The address keeps the place.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { errorText } from "@/components/frame"
import { core, type FoundJob } from "@/core/api"
import { agoOf } from "@/core/ages"
import { payOf, said } from "@/core/found-words"
import { addressOf, travelOf, viewOf } from "@/core/job-filters"
import { DocumentsOfJob } from "@/core/made-documents"
import { useParts } from "@/core/parts"
import { Posting } from "@/core/posting"
import { act, back, current, keyOf, nextPage, on, placeOf, start, summaryOf, take, undo, type Move, type Trip } from "@/core/travel"
import { cn } from "@/lib/utils"
import { Logo } from "@/sky/logo"
import { View } from "@/sky/scene"
import { viewColoursOf } from "@/sky/scenes"
import { Button } from "@/ui/button"
import { Panel } from "@/ui/panel"

const KEYS_OFF = "otium-travel-keys-off"
const count = (n: number): string => n.toLocaleString("en")

const watchLook = (changed: () => void) => {
  const seen = new MutationObserver(changed)
  seen.observe(document.documentElement, { attributeFilter: ["class"] })
  return () => seen.disconnect()
}
const useDark = (): boolean => useSyncExternalStore(watchLook, () => document.documentElement.classList.contains("dark"))

/** The texts of the job shown and of the next one, so that going on does not wait. */
function useText(id: string | undefined, next: string | undefined): string | null {
  const [texts, setTexts] = useState<Record<string, string>>({})
  const asked = useRef(new Set<string>())
  useEffect(() => {
    for (const job of [id, next]) {
      if (!job || asked.current.has(job)) continue
      asked.current.add(job)
      core.foundJob(job).then(
        ({ text }) => setTexts((t) => ({ ...t, [job]: text })),
        () => asked.current.delete(job),
      )
    }
  }, [id, next])
  return id === undefined ? null : (texts[id] ?? null)
}

export function TravelPage({ hash }: { hash: string }) {
  const [{ filters, page, job: named }] = useState(() => viewOf(hash))
  const [trip, setTrip] = useState<Trip<FoundJob> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<"posting" | "apply" | null>(null)
  const [keys, setKeys] = useState(() => localStorage.getItem(KEYS_OFF) === null)
  const working = useRef(false)
  const end = useRef<HTMLHeadingElement>(null)
  const main = useRef<HTMLElement>(null)
  const parts = useParts()
  const dark = useDark()
  const job = trip && current(trip)
  const text = useText(job?.id, trip?.jobs[trip.at + 1]?.id)

  const begin = useCallback(async (p: number, id: string | null) => {
    try {
      const found = await core.searchJobs(filters, p)
      setTrip(start(found, p, id))
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
  }, [filters])
  useEffect(() => void begin(page, named), [begin, page, named])

  const wanted = trip && nextPage(trip)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (wanted === null) return
    let stale = false
    core.searchJobs(filters, wanted).then(
      (found) => {
        if (stale) return
        setTrip((t) => t && take(t, wanted, found))
        setError(null)
      },
      (e: unknown) => !stale && setError(errorText(e)),
    )
    return () => {
      stale = true
    }
    // Asked again after each answer, also when the next page has the same number.
  }, [filters, wanted, trip?.jobs, tries])

  const place = trip && placeOf(trip)
  const at = trip ? { filters, page: place!.page, job: job?.id ?? null } : { filters, page, job: named }
  const here = travelOf(at)
  useEffect(() => {
    // Not an address of its own for each job: Back leads to the list.
    if (trip) window.history.replaceState(null, "", here)
  }, [trip, here])

  const loading = trip !== null && job === null && trip.more
  const over = trip !== null && job === null && !trip.more
  useEffect(() => {
    // The buttons are gone with the last job.
    if (over) end.current?.focus()
  }, [over])

  const make = async (j: FoundJob) => {
    // A job has one set of documents: with one there, it is shown with what can be done with it.
    if ((await core.madeDocuments(j.id)).length > 0) return setOpen("apply")
    const { id } = await core.makeDocuments({ job: j.id }, true)
    setTrip((t) => t && act(t, { did: "made", job: j, made: id }))
  }
  const takeBack = async () => {
    const last = trip && undo(trip)
    if (!last) return
    if (last.act.did === "made") {
      const { made } = last.act
      const set = (await core.madeDocuments(last.act.job.id)).find((m) => m.id === made)
      // Written by now: deleting them for good is asked beside them.
      if (set && set.files.length > 0) setOpen("apply")
      else if (set) await core.removeMade(made)
    } else await core.hideJob(last.act.job.id, last.act.job.hidden)
    // Only that step is taken back, whatever was read meanwhile.
    setTrip((t) => (t && undo(t)?.trip) ?? t)
  }
  const can: Record<Move, boolean> = {
    hide: job !== null,
    make: job !== null && parts.tailor,
    apply: job !== null && parts.apply && job.application === null,
    read: job !== null,
    undo: trip !== null && undo(trip) !== null,
    next: job !== null,
    back: trip !== null && trip.at > 0,
  }
  const move = async (what: Move) => {
    if (working.current || !can[what]) return
    working.current = true
    const pressed = document.activeElement
    try {
      setError(null)
      if (what === "next") setTrip((t) => t && on(t))
      if (what === "back") setTrip((t) => t && back(t))
      if (what === "read") setOpen("posting")
      if (what === "apply") setOpen("apply")
      if (what === "undo") await takeBack()
      if (what === "make") await make(job!)
      if (what === "hide") {
        await core.hideJob(job!.id, !job!.hidden)
        setTrip((t) => t && act(t, { did: "hid", job: job! }))
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      working.current = false
      // A button that is gone after its own press, such as the last Undo, leaves the focus on the page's main part.
      window.setTimeout(() => {
        if (pressed instanceof HTMLButtonElement && !pressed.isConnected && document.activeElement === document.body) main.current?.focus()
      }, 50)
    }
  }
  const latest = useRef(move)
  latest.current = move
  useEffect(() => {
    if (open) return
    const press = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input, textarea, select") !== null)
      const what = keyOf({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, repeat: e.repeat, typing }, keys)
      if (!what) return
      e.preventDefault()
      void latest.current(what)
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  }, [open, keys])
  const switchKeys = () => {
    if (keys) localStorage.setItem(KEYS_OFF, "1")
    else localStorage.removeItem(KEYS_OFF)
    setKeys(!keys)
  }

  // Past the last job its place stays, with the sun at its highest.
  const shown = job ?? trip?.jobs.at(-1) ?? null
  const c = shown ? viewColoursOf(shown, dark) : null
  const height = !trip || !place ? 0 : over ? 1 : (place.at - 1) / Math.max(1, place.of)
  const last = trip?.acts.at(-1)
  const list = addressOf({ ...at, job: null })
  const step = (what: Move, look: string, label: ReactNode, key: string) =>
    can[what] ? (
      <Button className={cn("min-h-13 px-5 text-base focus-visible:ring-current focus-visible:ring-offset-0", look)} {...(keys ? { "aria-keyshortcuts": key } : {})} onClick={() => move(what)}>
        {label}
        {keys ? <kbd aria-hidden className="font-sans text-sm font-medium opacity-80 pointer-coarse:hidden">{key === "ArrowRight" ? "→" : key === "ArrowLeft" ? "←" : key.toUpperCase()}</kbd> : null}
      </Button>
    ) : null
  const quiet = "border-transparent px-3.5 hover:bg-white/15"
  const outline = "border-current hover:bg-white/15"

  return (
    <div className="flex min-h-svh flex-col bg-(--sky) text-(--ink) motion-safe:transition-colors motion-safe:duration-500" style={{ "--sky": c?.sky ?? "var(--background)", "--ink": c?.ink ?? "var(--foreground)", "--near": c?.near ?? "var(--foreground)" } as React.CSSProperties}>
      <main ref={main} tabIndex={-1} className="relative isolate flex flex-1 flex-col overflow-hidden pb-[62vw] outline-none sm:pb-[18vw]">
        {shown ? <View job={shown} height={height} dark={dark} className="absolute right-0 bottom-0 -z-10 w-[200%] max-w-none sm:w-full" /> : null}
        <nav aria-label="Main" className="flex flex-wrap items-center justify-between gap-x-6 px-4 pt-3 text-sm font-semibold sm:px-10 sm:pt-4.5">
          <a href="#jobs" className="inline-flex min-h-11 items-center gap-2.5 rounded-lg font-heading text-2xl font-bold outline-current outline-offset-2 focus-visible:outline-3">
            <Logo className="size-7.5" />
            Otium
          </a>
          <span className="flex items-center gap-x-6">
            <button type="button" aria-pressed={keys} onClick={switchKeys} className="min-h-11 cursor-pointer rounded-lg outline-current outline-offset-2 hover:underline focus-visible:outline-3 pointer-coarse:hidden">{keys ? "Keys are on" : "Keys are off"}</button>
            <a href={list} className="inline-flex min-h-11 items-center rounded-lg underline outline-current outline-offset-2 focus-visible:outline-3">Back to the list</a>
          </span>
        </nav>
        <p role="status" className="sr-only">{job && place ? `${job.title}, ${job.company}. ${count(place.at)} of ${count(place.of)}.` : loading || (!trip && !error) ? "Reading the jobs" : ""}</p>
        {job ? (
          <article key={job.id} aria-label="Job" className="job-in flex max-w-160 min-w-0 flex-col items-start px-4 pt-6 break-words sm:px-10 sm:pt-9 lg:max-w-[52%]">
            <h1 className={cn(job.title.length > 36 ? "text-[clamp(1.75rem,3.1vw,2.875rem)]" : "text-[clamp(2.25rem,5vw,4.75rem)]", "leading-none font-extrabold tracking-[-0.03em] text-balance")}>{job.title}</h1>
            <p className="mt-4 font-heading text-2xl leading-tight font-semibold">{job.company}, {job.place || "place not stated"}</p>
            <p className="mt-1.5 text-[1.0625rem] font-semibold">
              {[said(job.kind), ...(job.workMode ? [said(job.workMode).toLowerCase()] : []), agoOf(job, new Date())].join(", ")}. {job.salary ? `${payOf(job.salary)}.` : "Pay not stated."}
            </p>
            {job.application ? <p className="mt-1.5 text-[1.0625rem] font-semibold">Your application: {job.application.status}.</p> : null}
            <p className="mt-4 line-clamp-4 max-w-[52ch] text-[1.0625rem] font-medium">{text === null ? "" : text.replace(/\s+/g, " ") || "This source gave no text."}</p>
            {step("read", "mt-3 border-current hover:bg-current/10", "Read all of it", "r")}
          </article>
        ) : null}
        {over ? (
          <div className="flex max-w-190 flex-col items-start gap-4 px-4 pt-9 sm:px-10">
            <h1 ref={end} tabIndex={-1} className="text-[clamp(2.25rem,5vw,4.75rem)] leading-[0.98] font-extrabold tracking-[-0.03em] text-balance outline-none">{trip.jobs.length === 0 ? "No job here" : "That was every job. Go outside."}</h1>
            <p className="font-heading text-2xl leading-tight font-semibold">{trip.jobs.length === 0 ? "This search has none left to go through." : summaryOf(trip)}</p>
          </div>
        ) : null}
      </main>
      <footer className="sticky bottom-0 flex flex-col gap-2 bg-(--near) px-4 pt-3 pb-4 text-white sm:px-10 sm:pb-6 motion-safe:transition-colors motion-safe:duration-500">
        <div className="flex min-h-11 flex-wrap items-center gap-x-4 font-semibold">
          {error ? (
            <>
              <p role="alert" className="min-w-0 break-words">That did not work: {error}</p>
              {!trip || loading ? <Button className={outline} onClick={() => (trip ? setTries((n) => n + 1) : begin(page, named))}>Try again</Button> : null}
            </>
          ) : (
            <p role="status" className="min-w-0 break-words">{last ? stepLine(last.did, last.job) : ""}</p>
          )}
          {step("undo", cn(quiet, "min-h-11 underline"), "Undo", "z")}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {step("apply", "border-transparent bg-sun px-7 font-bold text-sun-foreground hover:bg-[color-mix(in_oklch,var(--sun),white_14%)] focus-visible:ring-white", "Apply", "a")}
          {step("make", outline, "Make a CV and letter", "c")}
          {step("hide", outline, job?.hidden ? "Show again" : "Hide", "h")}
          {over && trip.jobs.length > 0 ? <Button look="main" className="focus-visible:ring-white" onClick={() => begin(1, null)}>Start again</Button> : null}
          <span className="flex flex-wrap items-center gap-1 sm:ml-auto">
            {step("back", quiet, "Back", "ArrowLeft")}
            {step("next", quiet, "Next", "ArrowRight")}
            {job && place ? <span className="px-2 font-semibold tabular-nums">{count(place.at)} of {count(place.of)}</span> : null}
          </span>
        </div>
      </footer>
      {job ? (
        <Panel open={open !== null} onClose={() => setOpen(null)} title={open === "apply" ? `Apply to ${job.company}` : job.title} about={open === "apply" ? job.title : `${job.company}, ${job.place || "place not stated"}`}>
          {open === "apply" ? (
            <DocumentsOfJob
              job={job.id}
              company={job.company}
              urls={job.links.map((l) => l.url)}
              applied={job.application !== null}
              onAsked={() => {
                setOpen(null)
                setTrip((t) => t && act(t, { did: "applied", job }))
              }}
            />
          ) : (
            <Posting job={job} text={text} />
          )}
        </Panel>
      ) : null}
    </div>
  )
}

/** The last step in words. */
const stepLine = (did: "hid" | "made" | "applied", job: FoundJob): string =>
  did === "applied" ? `Otium is applying to ${job.company}` : did === "made" ? `Otium writes a CV and letter for ${job.title}, ${job.company}` : `${job.hidden ? "Shown again" : "Hidden"}: ${job.title}, ${job.company}`
