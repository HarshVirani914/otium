// Settings, Job sources: how a run's jobs are split between the kinds of source, then one row a
// source with what the last run got from it, what failed and its switch.

import { useState } from "react"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { TrashIcon } from "lucide-react"

import { AddBoard } from "@/core/add-board"
import { core, type SourceState } from "@/core/api"
import { Searches } from "@/core/searches"
import { Shares } from "@/core/shares"
import { Split } from "@/core/split"
import { stageWords } from "@/core/words"
import { Confirm } from "@/components/confirm"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Skeleton } from "@/components/ui/skeleton"
import { usePoll } from "@/lib/use-poll"
import { TopicsForm } from "@/pages/settings-topics"
import { Button } from "@/ui/button"
import { Fold } from "@/ui/fold"
import { Panel } from "@/ui/panel"

export function SourcesPage() {
  const list = usePoll(core.sources, 5000)
  const board = usePoll(core.board, 5000)
  const status = usePoll(core.status, 5000)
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
  const sourcing = status.data?.sourcing
  const got = new Map((board.data?.sources ?? []).map((s) => [s.source, s]))
  // What gave the most in the last run leads; a source never read keeps its place after.
  const systems = [...new Set(list.data.sources.map((s) => s.system))].sort((a, b) => (got.get(b)?.found ?? -1) - (got.get(a)?.found ?? -1))
  const toggle = (s: SourceState, name: string) => (
    <Switch aria-label={`Read ${name}`} checked={s.state === "on"} disabled={busy === s.key} onCheckedChange={(on) => void act(s.key, "The source was not switched", () => core.setSource(s.key, on))} className="flex h-5 w-9 shrink-0 items-center rounded-full bg-input p-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring data-checked:bg-primary">
      <SwitchThumb className="size-4 rounded-full bg-foreground transition-transform data-checked:translate-x-4 data-checked:bg-primary-foreground" />
    </Switch>
  )

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <NoticeAlert notice={notice} />
      <Split shares={list.data.shares} onSaved={list.refresh} />
      <section className="flex min-w-0 flex-col gap-3" aria-label="Sources">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">
            Sources
            {sourcing && sourcing.found > 0 ? <span className="ml-2 font-normal text-muted-foreground">last run read {sourcing.found.toLocaleString()} postings and picked {sourcing.selected}</span> : null}
          </h2>
          <div className="flex gap-2">
            <Button onClick={() => setPanel("company")}>Add a company</Button>
            <Button onClick={() => setPanel("searches")}>Job board searches</Button>
          </div>
        </div>
        <div className="border-b">
          {systems.map((system) => {
            const boards = list.data!.sources.filter((s) => s.system === system)
            const errors = sourcing?.errors.filter((e) => e.system === system) ?? []
            const paused = boards.filter((s) => s.state === "paused").length
            const trouble = errors.length > 0 || paused > 0
            const name = (
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${trouble ? "bg-warning" : boards.some((s) => s.state === "on") ? "bg-success" : "bg-muted-foreground/50"}`} />
                <span className="truncate">{stageWords(system)}</span>
                {trouble ? <span className="truncate text-[13px] font-normal text-warning">{errors.length > 0 ? `${errors.length} could not be read fully` : `${paused} paused`}</span> : null}
              </span>
            )
            const result = got.get(system)
            const gave = result ? `${result.found.toLocaleString()} read · ${result.selected} picked` : "Not read in the last run"
            const only = boards.length === 1 && boards[0]!.kind === "portal" ? boards[0]! : null
            if (only)
              return (
                <div key={system} className="flex min-h-10 items-center gap-3 border-t pl-6 text-sm font-medium">
                  <span className="min-w-0 flex-1">{name}</span>
                  <span className="text-[13px] font-normal text-muted-foreground">{only.why ?? gave}</span>
                  {toggle(only, stageWords(system))}
                </div>
              )
            return (
              <Fold key={system} title={name} aside={gave}>
                <ul className="max-h-80 divide-y overflow-y-auto pl-6">
                  {boards.map((s) => {
                    const label = `${stageWords(s.system)} ${s.board}`
                    const wrong = errors.find((e) => e.board === s.board)?.error ?? s.why ?? s.error
                    return (
                      <li key={s.key} className="flex min-h-10 items-center gap-3 py-1 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block break-words">{s.board}</span>
                          {wrong ? <span className="block text-[13px] break-words text-muted-foreground">{wrong}</span> : null}
                        </span>
                        <span className="text-[13px] text-muted-foreground tabular-nums">{s.postings ?? ""}</span>
                        {s.removable ? (
                          <Confirm title={`Remove ${label} from your boards?`} about="Runs will no longer read it." confirm="Remove" onConfirm={() => void act(s.key, "The board was not removed", () => core.removeBoard(s.key))}>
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
      <Fold title="Exact shares and limits">
        <Shares />
      </Fold>
      <Panel open={panel !== null} onClose={() => setPanel(null)} title={panel === "company" ? "Add a company" : "Job board searches"} about={panel === "company" ? "Paste the address of its job board" : "What is searched for on each portal"}>
        {panel === "company" ? <AddBoard onAdded={list.refresh} /> : null}
        {panel === "searches" ? (
          <>
            <Searches />
            <TopicsForm topics={["Job boards", "Company boards"]} />
          </>
        ) : null}
      </Panel>
    </div>
  )
}
