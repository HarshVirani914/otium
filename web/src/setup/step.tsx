// The frame every step of the guided setup has: its question, what the user fills in, and the way
// on. Owns saving a step, saying what it still lacks and moving the focus to a new question; what a
// step asks and saves is the step's.

import { useEffect, useRef, useState, type ReactNode } from "react"

import { errorText } from "@/components/frame"
import type { Lack } from "@/core/setup-words"
import { Button } from "@/ui/button"

/** What a step is given to move on with. */
export interface Nav {
  back: () => Promise<void>
  /** Goes on and keeps the step for later; null where there is nothing to leave. */
  later: (() => Promise<void>) | null
  /** Asks the service what the step still lacks, and goes on when that is nothing. `check` looks at this Mac first. */
  done: (check?: boolean) => Promise<Lack[]>
}

type Props = {
  nav: Nav
  title: string
  about?: string
  /** The main button's words. */
  go?: string
  /** Its words while the step is being saved. */
  going?: string
  stuck?: boolean
  check?: boolean
  /** Saves the step; false stays on it. */
  onGo?: () => Promise<boolean | void>
  children?: ReactNode
}

export function Step({ nav, title, about, go = "Next", going = "One moment", stuck = false, check = false, onGo, children }: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lacks, setLacks] = useState<Lack[]>([])
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [])

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    setLacks([])
    try {
      await work()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      aria-label={title}
      className="flex min-w-0 flex-1 flex-col gap-7"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && !stuck) void run(async () => (await onGo?.()) !== false && setLacks(await nav.done(check)))
      }}
    >
      <div>
        <h1 ref={heading} tabIndex={-1} className="text-[clamp(2.125rem,3.6vw,3.25rem)] leading-[1.04] font-extrabold tracking-[-0.02em] text-balance outline-none">{title}</h1>
        {about ? <p className="mt-3 max-w-[56ch] text-[1.0625rem]">{about}</p> : null}
      </div>
      {children}
      <div className="mt-auto flex flex-col gap-4 pt-2">
        {error ? <p role="alert" className="max-w-[62ch] break-words text-destructive">{error}</p> : null}
        {lacks.length > 0 ? (
          <div role="alert" className="on-notice max-w-[62ch] rounded-3xl bg-notice px-6 py-4 text-notice-foreground">
            <p className="font-bold">Something is still missing</p>
            <ul>{lacks.map((l) => <li key={l.what} className="break-words">{l.what}</li>)}</ul>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit" look="main" disabled={stuck || busy}>{busy ? going : go}</Button>
          <Button className="min-h-12 px-6" disabled={busy} onClick={() => run(nav.back)}>Back</Button>
          {nav.later ? <Button look="quiet" className="min-h-12 underline" disabled={busy} onClick={() => run(nav.later!)}>Do this later</Button> : null}
        </div>
      </div>
    </form>
  )
}
