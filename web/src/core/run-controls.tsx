// Starting, stopping, resuming and closing a run from the dashboard, and the
// preflight checklist while none is open. The refusals shown are the commands' own.

import { useEffect, useRef, useState } from "react"
import { CircleCheckIcon, CircleXIcon, FlaskConicalIcon, PlayIcon, SquareIcon, ArchiveIcon, TriangleAlertIcon, type LucideIcon } from "lucide-react"

import { Choice } from "@/components/choice"
import { NoticeAlert, errorText, type Notice } from "@/components/frame"
import { Confirm } from "@/components/confirm"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { core, type Preflight, type Run } from "@/core/api"
import { stageWords } from "@/core/words"
import { usePoll } from "@/lib/use-poll"

const AGENTS = [
  { value: "claude", label: "Claude Code" },
  { value: "codex", label: "Codex" },
  { value: "hermes", label: "Hermes" },
  { value: "none", label: "I start the agent myself" },
]
const AGENT_KEY = "otium.agent"

/** The agent the Start buttons launch, kept in this browser. */
function useAgent(): [string, (agent: string) => void] {
  const [agent, set] = useState(() => {
    const kept = typeof localStorage === "undefined" ? null : localStorage.getItem(AGENT_KEY)
    return AGENTS.some((a) => a.value === kept) ? (kept as string) : "none"
  })
  return [agent, (next) => (set(next), localStorage.setItem(AGENT_KEY, next))]
}

/** How long a run may have no agent holding a task before the page says so. */
const IDLE_MS = 45_000

/** Says so when a run is open and no agent has worked on it for a while: starting a run alone starts no one. */
function NoAgent({ agent, run, onStart }: { agent: string; run: Run; onStart: () => void }) {
  const board = usePoll(core.board, 5000)
  const since = useRef<number | null>(null)
  const [, tick] = useState(0)
  const working = (board.data?.agents.length ?? 0) > 0
  useEffect(() => {
    since.current = working ? null : (since.current ?? Date.now())
    const id = setTimeout(() => tick((n) => n + 1), IDLE_MS + 500)
    return () => clearTimeout(id)
  }, [working, board.data])
  if (run.status !== "running" || run.paused || working || since.current === null || Date.now() - since.current < IDLE_MS) return null
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <TriangleAlertIcon className="size-4 shrink-0 text-warning" />
      <span className="mr-auto min-w-0">No agent is working on this run. Starting a run only opens it; an agent has to pick up its tasks.</span>
      {agent !== "none" ? (
        <Button size="sm" variant="outline" onClick={onStart}>Start {AGENTS.find((a) => a.value === agent)?.label}</Button>
      ) : (
        <span className="text-muted-foreground">Pick an agent above, or run <code>otium run</code> in a terminal.</span>
      )}
    </div>
  )
}

export function RunControls({ run, onChanged }: { run: Run | null; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)

  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    setNotice(null)
    try {
      await work()
    } catch (error) {
      setNotice({ tone: "error", title: "That did not work", text: errorText(error) })
    } finally {
      setBusy(null)
      await onChanged()
    }
  }
  const icon = (key: string, Icon: LucideIcon) => (busy === key ? <Spinner data-icon="inline-start" /> : <Icon data-icon="inline-start" />)
  const open = run !== null && run.status !== "closed"
  const [agent, setAgent] = useAgent()
  const start = async (dryRun: boolean) => {
    await core.start(dryRun)
    if (agent !== "none") await core.startAgent(agent, dryRun)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {!open ? (
          <>
            <Choice label="Agent the Start buttons launch" className="w-56" value={agent} options={AGENTS} onChange={setAgent} />
            <Button variant="outline" disabled={busy !== null} onClick={() => void act("dry", () => start(true))}>
              {icon("dry", FlaskConicalIcon)}
              Start a dry run
            </Button>
            <Confirm title="Start a live run?" about="The agent you picked submits real applications. A dry run does everything but the last click." confirm="Start the live run" onConfirm={() => void act("live", () => start(false))}>
              <Button disabled={busy !== null}>
                {icon("live", PlayIcon)}
                Start a live run
              </Button>
            </Confirm>
          </>
        ) : null}
        {run?.status === "running" ? (
          <Button variant="outline" className="border-destructive/50 text-destructive hover:bg-destructive/10" disabled={busy !== null} onClick={() => void act("stop", () => core.run("stop_run"))}>
            {icon("stop", SquareIcon)}
            Stop the run
          </Button>
        ) : null}
        {run?.status === "stopped" ? (
          <>
            <Button disabled={busy !== null} onClick={() => void act("resume", () => core.run("resume_run"))}>
              {icon("resume", PlayIcon)}
              Resume
            </Button>
            <Confirm title="Close this run for good?" about="A closed run is never resumed. Jobs it did not finish carry over to the next one." confirm="Close the run" onConfirm={() => void act("close", () => core.run("close_run"))}>
              <Button variant="outline" disabled={busy !== null}>
                {icon("close", ArchiveIcon)}
                Close the run
              </Button>
            </Confirm>
          </>
        ) : null}
      </div>
      <NoticeAlert notice={notice} />
      {run && open ? <NoAgent agent={agent} run={run} onStart={() => void act("agent", () => core.startAgent(agent, run.dryRun))} /> : null}
      {!open ? <Checklist /> : null}
    </div>
  )
}

function Checklist() {
  const result = usePoll(core.preflight, 15000)
  const preflight: Preflight | undefined = result.data?.preflight
  if (!preflight) return result.error ? <NoticeAlert notice={{ tone: "error", title: "Could not run the preflight checks", text: result.error }} /> : null
  const failed = preflight.checks.filter((c) => !c.ok)
  return (
    <section aria-label="Preflight" className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm">
      <h2 className="font-medium">{preflight.ok ? (failed.length === 0 ? "Ready to run" : "Ready to run, with something left out") : "Not ready to run"}</h2>
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {preflight.checks.map((c) => (
          <li key={c.name} className="flex gap-2">
            {c.ok ? <CircleCheckIcon aria-label="Passed" className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleXIcon aria-label="Failed" className={`mt-0.5 size-4 shrink-0 ${c.required ? "text-destructive" : "text-warning"}`} />}
            <span className="min-w-0">
              {stageWords(c.name)}
              {c.ok ? null : <span className="block break-words text-xs text-muted-foreground">{c.detail} {c.fix}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
