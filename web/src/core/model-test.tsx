// Tries one of the models Otium asks by itself: sends the saved one a short prompt and shows its
// answer, or why there is none. Which model it is, is chosen where this is shown.

import { useState } from "react"

import { control } from "@/api"
import { errorText } from "@/components/frame"
import { Button } from "@/ui/button"

export type ModelRole = "writer" | "judge" | "mail"

/** `unsaved` says that the choice beside it is not the saved one, which is what would be tried. */
export function ModelTest({ role, name, unsaved = false }: { role: ModelRole; name: string; unsaved?: boolean }) {
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const test = async () => {
    setResult(null)
    try {
      const r = await control.testTailoring(role)
      setResult(r.ok ? { ok: true, text: `It answered in ${((r.ms ?? 0) / 1000).toFixed(1)} seconds.` } : { ok: false, text: r.error ?? "It did not answer." })
    } catch (e) {
      setResult({ ok: false, text: errorText(e) })
    }
  }
  return (
    <div className="flex flex-col items-start gap-1.5 text-sm">
      <Button onClick={test} disabled={unsaved}>Try {name}</Button>
      <p className="text-[0.875rem] text-muted-foreground">{unsaved ? "Save first, then try it." : "Sends one short question. The first answer can take a minute or two."}</p>
      <div role="status" className="break-words">{result?.ok ? result.text : null}</div>
      {result && !result.ok ? <p role="alert" className="break-words text-destructive">{result.text}</p> : null}
    </div>
  )
}
