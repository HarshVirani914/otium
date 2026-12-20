// Settings, Search: how a run reads and judges what it finds. What it looks for (titles, places,
// kinds of job) is the saved searches of the profile, edited on the Profile page.

import { useState } from "react"

import { control, type SettingItem } from "@/api"
import { core } from "@/core/api"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { usePoll } from "@/lib/use-poll"
import { TopicsForm } from "@/pages/settings-topics"
import { Fold } from "@/ui/fold"
import { Segments } from "@/ui/segments"

const TOPICS = ["Places and language", "Dealbreakers and match"]
const GERMAN = "search.german.max_level"

export function SearchSettings() {
  const all = usePoll(control.settingsAll, 3000)
  const status = usePoll(core.status, 10_000)
  const [notice, setNotice] = useState<Notice>(null)
  if (!all.data) return all.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the settings", text: all.error }} /> : <Skeleton className="h-64" />

  const items = new Map(all.data.topics.flatMap((t) => t.settings.map((s) => [s.key, s] as const)))
  const german = items.get(GERMAN)
  const sourcing = status.data?.sourcing

  const setGerman = async (value: string) => {
    try {
      await control.applySettings({ set: { [GERMAN]: value }, reset: [] })
      setNotice(null)
      await all.refresh()
    } catch (error) {
      setNotice({ tone: "error", title: "The level was not saved", text: errorText(error) })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <NoticeAlert notice={notice} />
      {sourcing && sourcing.found > 0 ? (
        <p className="text-sm text-muted-foreground">
          In the last run <span className="font-medium text-foreground">{sourcing.scored.toLocaleString()}</span> of {sourcing.found.toLocaleString()} postings matched these rules.
        </p>
      ) : null}
      <dl className="divide-y border-y">
        {german ? (
          <Answer title="German level" about="The most a posting may ask for">
            <Levels item={german} onChange={(v) => void setGerman(v)} />
          </Answer>
        ) : null}
      </dl>
      <Fold title="More rules" aside="Freshness, hours, match">
        <TopicsForm topics={TOPICS.slice(1)} skip={[GERMAN]} />
      </Fold>
    </div>
  )
}

function Answer({ title, about, children }: { title: string; about: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-sm font-medium">
        {title}
        <span className="block text-[13px] font-normal text-muted-foreground">{about}</span>
      </dt>
      <dd className="flex min-w-0 items-start gap-3">{children}</dd>
    </div>
  )
}

function Levels({ item, onChange }: { item: SettingItem; onChange: (v: string) => void }) {
  if (item.kind.type !== "choice") return null
  return <Segments label="Highest German level a posting may ask for" value={String(item.value)} options={item.kind.options.map((o) => ({ value: o, label: o || "Any" }))} onChange={onChange} />
}
