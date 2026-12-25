// Settings, Job sources: one row a source with when it was last read, how many postings it
// gave, what failed and its switch.

import { useState } from "react"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { TrashIcon } from "lucide-react"

import { AddBoard } from "@/core/add-board"
import { core, type SourceState } from "@/core/api"
import { stageWords } from "@/core/words"
import { Confirm } from "@/components/confirm"
import { NoticeAlert, clock, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { usePoll } from "@/lib/use-poll"
import { TopicsForm } from "@/pages/settings-topics"
import { Button } from "@/ui/button"
import { Fold } from "@/ui/fold"
import { Panel } from "@/ui/panel"

export function SourcesPage() {
  const list = usePoll(core.sources, 5000)
  const [panel, setPanel] = useState<"company" | "searches" | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  if (!list.data) return list.error ? <NoticeAlert notice={{ tone: "error", title: "Could not list the sources", text: list.error }} /> : <Skeleton className="h-64" />

  const act = async (key: string, title: string, work: () => Promise<unknown>) => {
    setBusy(key)
    try {
      await work()
      setNotice(null)
      await list.refresh()
    } catch (error) {
      setNotice({ tone: "error", title, text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }
  const found = (system: string) => list.data!.sources.reduce((n, s) => n + (s.system === system ? (s.postings ?? 0) : 0), 0)
  // What gives the most leads.
  const systems = [...new Set(list.data.sources.map((s) => s.system))].sort((a, b) => found(b) - found(a))
  const toggle = (s: SourceState, name: string) => (
    <Switch aria-label={`Read ${name}`} checked={s.state === "on"} disabled={busy === s.key} onCheckedChange={(on) => void act(s.key, "The source was not switched", () => core.setSource(s.key, on))} className="flex h-5 w-9 shrink-0 items-center rounded-full bg-input p-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring data-checked:bg-primary">
      <SwitchThumb className="size-4 rounded-full bg-foreground transition-transform data-checked:translate-x-4 data-checked:bg-primary-foreground" />
    </Switch>
  )

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <NoticeAlert notice={notice} />
      <section className="flex min-w-0 flex-col gap-3" aria-label="Sources">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">
            Sources
          </h2>
          <div className="flex gap-2">
            <Button onClick={() => setPanel("company")}>Add a company</Button>
            <Button onClick={() => setPanel("searches")}>Portals and boards</Button>
          </div>
        </div>
        <div className="border-b">
          {systems.map((system) => {
            const boards = list.data!.sources.filter((s) => s.system === system)
            const errors = boards.filter((s) => s.state === "on" && s.error !== null)
            const paused = boards.filter((s) => s.state === "paused").length
            const trouble = errors.length > 0 || paused > 0
            const name = (
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${trouble ? "bg-warning" : boards.some((s) => s.state === "on") ? "bg-success" : "bg-muted-foreground/50"}`} />
                <span className="truncate">{stageWords(system)}</span>
                {trouble ? <span className="truncate text-[0.875rem] font-normal text-warning">{errors.length > 0 ? `${errors.length} could not be read fully` : `${paused} paused`}</span> : null}
              </span>
            )
            const last = boards.map((s) => s.lastReadAt ?? "").sort().at(-1)
            const gave = last ? `${found(system).toLocaleString()} jobs · read ${clock(last)}` : "Not read yet"
            const only = boards.length === 1 && boards[0]!.kind === "portal" ? boards[0]! : null
            if (only)
              return (
                <div key={system} className="flex min-h-10 items-center gap-3 border-t pl-6 text-sm font-medium">
                  <span className="min-w-0 flex-1">{name}</span>
                  <span className="text-[0.875rem] font-normal text-muted-foreground">{only.why ?? gave}</span>
                  {toggle(only, stageWords(system))}
                </div>
              )
            return (
              <Fold key={system} title={name} aside={gave}>
                <ul className="max-h-80 divide-y overflow-y-auto pl-6">
                  {boards.map((s) => {
                    const label = `${stageWords(s.system)} ${s.board}`
                    const wrong = s.why ?? s.error ?? s.foundBy
                    return (
                      <li key={s.key} className="flex min-h-10 items-center gap-3 py-1 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block break-words">{s.board}</span>
                          {wrong ? <span className="block text-[0.875rem] break-words text-muted-foreground">{wrong}</span> : null}
                        </span>
                        <span className="text-[0.875rem] text-muted-foreground tabular-nums">{s.postings ?? ""}</span>
                        {s.removable ? (
                          <Confirm title={`Remove ${label} from your boards?`} about="Otium will no longer read it." confirm="Remove" onConfirm={() => void act(s.key, "The board was not removed", () => core.removeBoard(s.key))}>
                            <Button look="quiet" aria-label={`Remove ${label}`} disabled={busy === s.key}>
                              <TrashIcon aria-hidden />
                            </Button>
                          </Confirm>
                        ) : null}
                        {toggle(s, label)}
                      </li>
                    )
                  })}
                </ul>
              </Fold>
            )
          })}
        </div>
      </section>
      <Panel open={panel !== null} onClose={() => setPanel(null)} title={panel === "company" ? "Add a company" : "Portals and boards"} about={panel === "company" ? "Paste the address of its job board" : "Which portals are read. What they are asked for is your searches, on the Profile page"}>
        {panel === "company" ? <AddBoard onAdded={list.refresh} /> : null}
        {panel === "searches" ? <TopicsForm topics={["Job boards", "Company boards"]} /> : null}
      </Panel>
    </div>
  )
}
