// Changing the German lines of a base CV, each under the English one it stands for. Owns what is
// typed until it is saved; which lines need German is the service's to say.

import { useState } from "react"

import { errorText } from "@/components/frame"
import { core, type BaseCv } from "@/core/api"
import { germanLines } from "@/core/cv-words"
import { Button } from "@/ui/button"
import { AreaField } from "@/ui/field"

export function CvGerman({ base, onSaved, onClose }: { base: BaseCv; onSaved: (base: BaseCv) => Promise<void>; onClose: () => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const lines = germanLines(base)
  const changed = lines.flatMap((l) => {
    const german = typed[l.text]?.trim()
    return german && german !== l.german ? [{ text: l.text, german }] : []
  })
  const save = async () => {
    try {
      await onSaved(await core.editBase(base.id, base.version, { set_german: changed }))
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <form
      aria-label={`German wording of ${base.family}`}
      className="flex flex-col gap-5 rounded-3xl bg-card p-5 text-sm sm:p-7"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div>
        <h2 className="text-2xl leading-tight font-bold">Change the German</h2>
        <p className="mt-1 text-muted-foreground">Each line must say the same as the English one under it. {base.status === "approved" ? "Saving makes a new draft; the approved one stays in use until you approve the draft." : ""}</p>
      </div>
      {lines.map((l, i) => (
        <AreaField key={l.text} name={`Line ${i + 1}`} value={typed[l.text] ?? l.german} max={1200} hint={l.text} onChange={(text) => setTyped({ ...typed, [l.text]: text })} />
      ))}
      {error ? <p role="alert" className="break-words text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" look="primary" className="min-h-12 px-6" disabled={changed.length === 0}>Save the German</Button>
        <Button className="min-h-12 px-6" onClick={onClose}>{changed.length === 0 ? "Close" : "Discard my changes"}</Button>
      </div>
    </form>
  )
}
