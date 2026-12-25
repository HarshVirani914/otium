// What rules a job out in every search: German, weekly hours, places and work permit, with the finer
// rules folded. These are settings, so each saves by itself, unlike the searches above them.

import { useEffect, useState } from "react"

import { control, type SettingItem } from "@/api"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { RULE_TOPICS } from "@/core/search-words"
import { usePoll } from "@/lib/use-poll"
import { TopicsForm } from "@/pages/settings-topics"
import { NumberField, SwitchField } from "@/ui/field"
import { Fold } from "@/ui/fold"
import { Segments } from "@/ui/segments"

const LEVEL = "search.german.max_level"
const HOURS = "search.dealbreakers.max_hours"
const LEAVES_OUT = [
  ["search.dealbreakers.work_permit", "Is tied to another country"],
  ["search.dealbreakers.location", "Needs a move or office days your profile rules out"],
  ["search.dealbreakers.german", "Clearly asks for more German than this"],
] as const

/** `onChanged` is told after a rule is saved, since it changes what every search fits. */
export function Rules({ onChanged }: { onChanged: () => void }) {
  const all = usePoll(control.settingsAll, 0)
  const [notice, setNotice] = useState<Notice>(null)
  if (!all.data) return all.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the rules", text: all.error }} /> : <Skeleton className="h-64" />
  const items = new Map(all.data.topics.flatMap((t) => t.settings.map((s) => [s.key, s] as const)))
  const save = async (key: string, value: unknown) => {
    try {
      await control.applySettings({ set: { [key]: value }, reset: [] })
      setNotice(null)
    } catch (error) {
      setNotice({ tone: "error", title: "The rule was not saved", text: errorText(error) })
    }
    await all.refresh()
    onChanged()
  }
  const level = items.get(LEVEL)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <NoticeAlert notice={notice} />
      <div className="flex flex-col gap-1">
        {LEAVES_OUT.map(([key, name]) => (
          <SwitchField key={key} name={name} checked={items.get(key)?.value === true} onChange={(on) => void save(key, on)} />
        ))}
        {level?.kind.type === "choice" ? (
          <div className="pb-2 pl-14">
            <Segments label="The most German a job may ask for" value={String(level.value)} options={level.kind.options.map((o) => ({ value: o, label: o || "Any" }))} onChange={(v) => void save(LEVEL, v)} />
          </div>
        ) : null}
        <MostHours item={items.get(HOURS)} onSave={(hours) => void save(HOURS, hours)} />
      </div>
      <Fold title="How well a job must match, and which come first">
        <TopicsForm topics={RULE_TOPICS} skip={[LEVEL, HOURS, ...LEAVES_OUT.map(([key]) => key)]} />
      </Fold>
    </div>
  )
}

/** Saved once it is finished: with Enter, or by leaving it. */
function MostHours({ item, onSave }: { item: SettingItem | undefined; onSave: (hours: number | null) => void }) {
  const kept = typeof item?.value === "number" ? item.value : null
  const [typed, setTyped] = useState(kept)
  useEffect(() => setTyped(kept), [kept])
  const save = () => typed !== kept && onSave(typed)
  return (
    <div onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()}>
      <NumberField name="Asks for more hours a week than" value={typed} onChange={setTyped} placeholder="Any number is fine" className="max-w-60" />
    </div>
  )
}
