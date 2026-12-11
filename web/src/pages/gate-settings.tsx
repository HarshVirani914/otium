// Settings, Applying: which jobs Otium sends on its own and which wait for you. One line a case,
// saved on click.

import { useState } from "react"

import { control } from "@/api"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { usePoll } from "@/lib/use-poll"
import { Segments } from "@/ui/segments"

const CASES = [
  ["pipeline.approval.company_system", "A known application system"],
  ["pipeline.approval.company_page", "A company's own page"],
  ["pipeline.approval.new_system", "The first time on a system"],
  ["pipeline.approval.ask_band", "A weaker match"],
  ["pipeline.approval.new_text", "A letter with a newly written sentence"],
  ["pipeline.approval.watch_list", "A company on your watch list"],
] as const
const ALWAYS = "pipeline.approval.always"
const CHOICES = [
  { value: "apply", label: "Send it" },
  { value: "ask", label: "Ask me" },
  { value: "never", label: "Leave to me" },
]

export function GateSettings() {
  const all = usePoll(control.settingsAll, 3000)
  const [notice, setNotice] = useState<Notice>(null)
  if (!all.data) return all.error ? <NoticeAlert notice={{ tone: "error", title: "Could not load the settings", text: all.error }} /> : <Skeleton className="h-64" />
  const values = new Map(all.data.topics.flatMap((t) => t.settings.map((s) => [s.key, s.value] as const)))
  const always = values.get(ALWAYS) === true

  const save = async (key: string, value: unknown) => {
    try {
      await control.applySettings({ set: { [key]: value }, reset: [] })
      setNotice(null)
      await all.refresh()
    } catch (error) {
      setNotice({ tone: "error", title: "The choice was not saved", text: errorText(error) })
    }
  }
  const line = "flex min-h-12 flex-wrap items-center justify-between gap-2 py-2 text-sm"

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">When Otium asks you first</h2>
      <NoticeAlert notice={notice} />
      <div className="divide-y border-y">
        <div className={line}>
          <span>Every application</span>
          <Segments label="Every application" value={always ? "ask" : "apply"} options={[{ value: "apply", label: "Only the cases below" }, { value: "ask", label: "Always ask" }]} onChange={(v) => void save(ALWAYS, v === "ask")} />
        </div>
        {always
          ? null
          : CASES.map(([key, label]) => (
              <div key={key} className={line}>
                <span>{label}</span>
                <Segments label={label} value={String(values.get(key) ?? "")} options={CHOICES} onChange={(v) => void save(key, v)} />
              </div>
            ))}
      </div>
    </section>
  )
}
