// Settings, Search: what a run looks for, as four short answers. Each long list is shown by its
// first few words and edited in a panel; the rules touched rarely are folded away.

import { useState } from "react"
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control"

import { control, type SettingItem } from "@/api"
import { core } from "@/core/api"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { usePoll } from "@/lib/use-poll"
import { TopicsForm } from "@/pages/settings-topics"
import { Button } from "@/ui/button"
import { Fold } from "@/ui/fold"
import { Panel } from "@/ui/panel"

const TOPICS = ["What to look for", "Places and language", "Dealbreakers and match"]
const LISTS = [
  { title: "Roles you want", about: "A job's title must name one", keys: ["search.titles.en", "search.titles.de"], none: "No roles yet, so no job matches" },
  { title: "Never show", about: "A title with one of these is dropped", keys: ["search.exclusions"], none: "Nothing is excluded" },
  { title: "Where", about: "Places, and regions for remote work", keys: ["search.locations.inside", "search.locations.remote_open_to"], none: "Anywhere" },
]
const GERMAN = "search.german.max_level"
const SHOWN = 7

export function SearchSettings() {
  const all = usePoll(control.settingsAll, 3000)
  const status = usePoll(core.status, 10_000)
  const [editing, setEditing] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  if (!all.data) return all.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the settings", text: all.error }} /> : <Skeleton className="h-64" />

  const items = new Map(all.data.topics.flatMap((t) => t.settings.map((s) => [s.key, s] as const)))
  const words = (keys: string[]) => keys.flatMap((k) => (items.get(k)?.value as string[] | undefined) ?? [])
  const german = items.get(GERMAN)
  const sourcing = status.data?.sourcing
  const list = LISTS.find((l) => l.title === editing)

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
        {LISTS.map((l) => {
          const values = words(l.keys)
          return (
            <Answer key={l.title} title={l.title} about={l.about}>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                {values.slice(0, SHOWN).map((v) => (
                  <span key={v} className="rounded-[6px] bg-accent px-2 py-0.5 text-[13px]">{v}</span>
                ))}
                {values.length > SHOWN ? <span className="px-1 text-[13px] text-muted-foreground">+{values.length - SHOWN} more</span> : null}
                {values.length === 0 ? <span className="text-[13px] text-muted-foreground">{l.none}</span> : null}
              </div>
              <Button look="quiet" aria-label={`Edit ${l.title.toLowerCase()}`} onClick={() => setEditing(l.title)}>Edit</Button>
            </Answer>
          )
        })}
        {german ? (
          <Answer title="German level" about="The most a posting may ask for">
            <Levels item={german} onChange={(v) => void setGerman(v)} />
          </Answer>
        ) : null}
      </dl>
      <Fold title="More rules" aside="Freshness, hours, match">
        <TopicsForm topics={TOPICS.slice(1)} skip={[...LISTS.flatMap((l) => l.keys), GERMAN]} />
      </Fold>
      <Panel open={list !== undefined} onClose={() => setEditing(null)} title={list?.title ?? ""} about={list?.about ?? ""}>
        {list ? <TopicsForm key={list.title} topics={TOPICS} only={list.keys} /> : null}
      </Panel>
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
  return (
    <SegmentedControl aria-label="Highest German level a posting may ask for" value={String(item.value)} onValueChange={(v) => onChange(String(v))} className="flex flex-wrap gap-1">
      {item.kind.options.map((o) => (
        <SegmentedControlItem key={o} value={o} className="h-8 min-w-10 rounded-[6px] border border-input px-3 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-checked:border-foreground data-checked:text-foreground">
          {o || "Any"}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
