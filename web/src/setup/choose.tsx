// The setup's first question: which of the three things Otium does the user wants. What is picked is
// switched on; the steps that follow are the ones it needs.

import { useState } from "react"
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox"
import { CheckIcon } from "lucide-react"

import { control } from "@/api"
import { errorText } from "@/components/frame"
import type { Parts } from "@/core/autopilot-words"
import { TITLES } from "@/core/setup-words"
import { Ask } from "@/ui/ask"
import { Button } from "@/ui/button"

const PARTS: { part: keyof Parts; name: string; about: string }[] = [
  { part: "search", name: "Find jobs", about: "Reads company pages and job sites, and lists every job once." },
  { part: "tailor", name: "Write CVs and letters", about: "Only from facts you approved. Needs a model, such as Claude Code." },
  { part: "apply", name: "Send applications", about: "Fills in the form and sends it. Needs Google Chrome and an agent, such as Claude Code." },
]

export function Choose({ parts, first, onPicked, onStart }: { parts: Parts; /** Whether nothing was set up before, so that nothing can be waiting to go out. */ first: boolean; onPicked: (n: number) => void; onStart: () => Promise<void> }) {
  const [on, setOn] = useState(parts)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const none = !Object.values(on).includes(true)
  const pick = (part: keyof Parts, to: boolean) => {
    const next = { ...on, [part]: to }
    setOn(next)
    setAsking(false)
    onPicked(Object.values(next).filter(Boolean).length)
  }
  const start = async () => {
    try {
      const set = Object.fromEntries(PARTS.filter(({ part }) => on[part] !== parts[part]).map(({ part }) => [`pipeline.parts.${part}`, on[part]]))
      if (Object.keys(set).length > 0) await control.applySettings({ set, reset: [] })
      await onStart()
    } catch (e) {
      setError(errorText(e))
    }
  }
  // Switching a part on again lets go what waited for it.
  const careful = !first && PARTS.some(({ part }) => on[part] && !parts[part])
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-7">
      <div>
        <h1 className="text-[clamp(2.125rem,3.6vw,3.25rem)] leading-[1.04] font-extrabold tracking-[-0.02em] text-balance">{TITLES.choose}</h1>
        <p className="mt-3 max-w-[56ch] text-[1.0625rem]">Pick one or all three. Each works alone, and you can add the others later.</p>
      </div>
      <fieldset className="border-b-2 border-foreground">
        <legend className="sr-only">What Otium does</legend>
        {PARTS.map(({ part, name, about }) => (
          <label key={part} className="flex cursor-pointer items-start gap-4 border-t-2 border-foreground py-4">
            <Checkbox aria-label={name} checked={on[part]} onCheckedChange={(v) => pick(part, v === true)} className="mt-0.5 grid size-6.5 shrink-0 place-items-center rounded-lg border-2 border-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-checked:bg-primary data-checked:text-primary-foreground">
              <CheckboxIndicator><CheckIcon aria-hidden className="size-4.5" strokeWidth={3} /></CheckboxIndicator>
            </Checkbox>
            <span className="min-w-0">
              <span className="block font-heading text-[1.375rem] leading-tight font-bold">{name}</span>
              <span className="block">{about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="mt-auto flex flex-col items-start gap-4 pt-2">
        {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
        {asking ? (
          <Ask title="Switch it on?" text="Applications that waited for it can go out again: those you asked for, and Autopilot's if it is set to send by itself." yes="Yes, go on" onYes={start} onNo={() => setAsking(false)} />
        ) : (
          <Button look="main" disabled={none} onClick={() => (careful ? setAsking(true) : start())}>{none ? "Pick at least one" : "Start"}</Button>
        )}
      </div>
    </div>
  )
}
