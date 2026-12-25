// Settings that save themselves: their values as stored, and saving one the moment it is changed.
// Which control shows a setting is the page's.

import { useState } from "react"

import { control } from "@/api"
import { errorText } from "@/components/frame"
import { usePoll } from "@/lib/use-poll"

export function useSettings(onSaved?: () => Promise<void>) {
  const all = usePoll(control.settingsAll, 0)
  const [error, setError] = useState<string | null>(null)
  const values = all.data ? new Map(all.data.topics.flatMap((t) => t.settings.map((s) => [s.key, s.value] as const))) : null
  const save = async (set: Record<string, unknown>) => {
    try {
      await control.applySettings({ set, reset: [] })
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
    await Promise.all([all.refresh(), onSaved?.()])
  }
  /** `values` is null until they are loaded; `error` says why the last change was not saved, or why nothing loads. */
  return { values, error: error ?? (all.data ? null : all.error), save }
}
