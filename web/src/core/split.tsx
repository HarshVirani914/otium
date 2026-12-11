// How a run's jobs are split between the three kinds of source: one bar with two handles.

import { useState } from "react"
import { Slider, SliderControl, SliderThumb, SliderTrack } from "@ui-sdk/react/slider"

import { core, type Share, type ShareKind } from "@/core/api"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Button } from "@/ui/button"

const KINDS: [ShareKind, string, string][] = [
  ["portals", "Job portals", "bg-foreground/70"],
  ["agency", "Agentur für Arbeit", "bg-foreground/40"],
  ["company_boards", "Company boards", "bg-foreground/20"],
]

export function Split({ shares, onSaved }: { shares: Share[]; onSaved: () => Promise<unknown> }) {
  const of = (kind: ShareKind) => shares.find((s) => s.kind === kind)?.share ?? 0
  const stored = [of("portals"), of("portals") + of("agency")]
  /** Where the handles were moved to and not yet saved. */
  const [moved, setMoved] = useState<number[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  if (shares.length === 0) return null
  const [first, second] = (moved ?? stored) as [number, number]
  const parts = [first, second - first, 100 - second]
  const changed = moved !== null && (first !== stored[0] || second !== stored[1])

  const save = async (input: Parameters<typeof core.setShares>[0]) => {
    setBusy(true)
    try {
      await core.setShares(input)
      await onSaved()
      setMoved(null)
      setNotice(null)
    } catch (error) {
      setNotice({ tone: "error", title: "The split was not saved", text: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium">How a run's jobs are split</h2>
        <p className="text-[13px] text-muted-foreground">Drag the handles. A kind that runs short passes its places to the others.</p>
      </div>
      <NoticeAlert notice={notice} />
      <Slider value={[first, second]} step={5} onValueChange={(v) => setMoved(v as number[])}>
        <SliderControl className="flex h-6 w-full touch-none items-center">
          <SliderTrack className="relative flex h-2 w-full rounded-full bg-border">
            {KINDS.map(([kind, , color], i) => (
              <span key={kind} aria-hidden className={`h-full first:rounded-l-full last:rounded-r-full ${color}`} style={{ width: `${parts[i]}%` }} />
            ))}
            <SliderThumb index={0} aria-label="Where job portals end" className="h-6 w-2 rounded-full border border-background bg-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <SliderThumb index={1} aria-label="Where Agentur für Arbeit ends" className="h-6 w-2 rounded-full border border-background bg-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </SliderTrack>
        </SliderControl>
      </Slider>
      <ul className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
        {KINDS.map(([kind, label, color], i) => (
          <li key={kind} className="flex items-center gap-2">
            <span aria-hidden className={`size-2 rounded-full ${color}`} />
            {label}
            <span className="text-muted-foreground tabular-nums">{parts[i]}%</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        {changed ? (
          <>
            <Button look="primary" disabled={busy} onClick={() => void save({ shares: { portals: parts[0], agency: parts[1], company_boards: parts[2] } })}>Save the split</Button>
            <Button look="quiet" disabled={busy} onClick={() => setMoved(null)}>Cancel</Button>
          </>
        ) : (
          <Button look="quiet" className="-ml-3" disabled={busy} onClick={() => void save({ preset: "germany" })}>Use the usual split for Germany</Button>
        )}
      </div>
    </section>
  )
}
